"use server";

import { cookies } from "next/headers";
import { refresh, revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ActionResult, DevActionState } from "@/app/action-types";
import { approve, reject, saveEdit, VIEWER_COOKIE, viewerFrom } from "@/lib/actions";
import { appDevContext, appDirs, isDemo } from "@/lib/app-env";
import { readClock } from "@/lib/clock";
import { NoLiveBlockError, reset, runNext, runUntil, skipNext, type StepResult } from "@/lib/dev";
import { SgtTimestamp } from "@/lib/schemas";
import { loadPeople } from "@/lib/worker";

// Server Actions behind the dashboard's buttons (spec §3, §10, §11; ADR 0035).
// Thin entry points: each reads the environment, the viewer cookie and (for
// edit, approve and send back) the clock, then calls lib/dev.ts or
// lib/actions.ts, which decide everything and check the role again (R11, R12,
// R39). Reachable by direct
// POST, so every check happens here, never only in the UI.

/** A form field as a string, or undefined when missing or a file. */
function field(formData: FormData, name: string): string | undefined {
  const value = formData.get(name);
  return typeof value === "string" ? value : undefined;
}

async function viewerCookie(): Promise<string | undefined> {
  return (await cookies()).get(VIEWER_COOKIE)?.value;
}

/** "Viewing as": sets the `hawk_viewer` cookie to the chosen person (unknown means Maya, `viewerFrom`). */
export async function setViewerAction(formData: FormData): Promise<void> {
  const { seedDir } = appDirs(process.env, process.cwd());
  const viewer = viewerFrom(field(formData, "viewer"), loadPeople(seedDir));
  (await cookies()).set(VIEWER_COOKIE, viewer.id, { path: "/", sameSite: "lax", httpOnly: true });
}

/**
 * The dev panel and a card's "Run check now" (spec §10). The form's `step` is
 * `run`, `skip`, `until` (with `until`, a slot from the select) or `reset`.
 * Demo only. A refused step (`NoLiveBlockError`) comes back as `error`; any
 * other error is thrown.
 */
export async function devStepAction(prev: DevActionState, formData: FormData): Promise<DevActionState> {
  const seq = prev.seq + 1;
  const source = field(formData, "source") || "panel";
  const refuse = (error: string): DevActionState => ({ seq, alerts: [], error, source });

  if (!isDemo(process.env)) return refuse("The dev panel is off: it needs HAWK_DEMO=true.");

  const env = process.env;
  const cwd = process.cwd();
  let result: StepResult;
  try {
    switch (field(formData, "step")) {
      case "run":
        result = await runNext(appDevContext(env, cwd, await viewerCookie()));
        break;
      case "skip":
        result = await skipNext(appDevContext(env, cwd, await viewerCookie()));
        break;
      case "until": {
        const until = SgtTimestamp.safeParse(field(formData, "until"));
        if (!until.success) return refuse("Pick a check time to run until.");
        result = await runUntil(appDevContext(env, cwd, await viewerCookie()), new Date(until.data));
        break;
      }
      case "reset":
        result = await reset(appDirs(env, cwd));
        break;
      default:
        return refuse("Unknown dev step.");
    }
  } catch (error) {
    if (error instanceof NoLiveBlockError) return refuse(error.message);
    throw error;
  }

  refresh();
  return { seq, alerts: result.newAlerts, error: null, source };
}

/**
 * R12: saves the edit page's JSON (`blockId`, `json`) as the next version,
 * through `saveEdit` with the viewer from the cookie and `now` from the clock.
 */
export async function saveEditAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const blockId = field(formData, "blockId");
  const json = field(formData, "json");
  if (!blockId || json === undefined) return { ok: false, error: "The form is missing the block id or the JSON." };

  const { seedDir, stateDir } = appDirs(process.env, process.cwd());
  const viewer = viewerFrom(await viewerCookie(), loadPeople(seedDir));
  const result = saveEdit({ stateDir, seedDir, viewerId: viewer.id, blockId, json, now: readClock(stateDir) });
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/");
  return { ok: true, version: result.version, lint: result.lint };
}

/**
 * R11: approves `blockId` v`version` through `approve` with the viewer from
 * the cookie and `now` from the clock; on success, back to the dashboard.
 */
export async function approveAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const blockId = field(formData, "blockId");
  const version = Number(field(formData, "version"));
  if (!blockId || !Number.isInteger(version) || version < 1) {
    return { ok: false, error: "The form is missing the block id or a valid version." };
  }

  const { seedDir, stateDir } = appDirs(process.env, process.cwd());
  const people = loadPeople(seedDir);
  const viewer = viewerFrom(await viewerCookie(), people);
  const result = approve({ stateDir, viewerId: viewer.id, blockId, version, people, now: readClock(stateDir) });
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/");
  redirect("/");
}

/**
 * R39: sends `blockId` v`version` back to draft with the form's `reason`,
 * through `reject` with the viewer from the cookie and `now` from the clock;
 * on success, back to the dashboard.
 */
export async function rejectAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const blockId = field(formData, "blockId");
  const version = Number(field(formData, "version"));
  if (!blockId || !Number.isInteger(version) || version < 1) {
    return { ok: false, error: "The form is missing the block id or a valid version." };
  }

  const { seedDir, stateDir } = appDirs(process.env, process.cwd());
  const people = loadPeople(seedDir);
  const viewer = viewerFrom(await viewerCookie(), people);
  const result = reject({
    stateDir,
    viewerId: viewer.id,
    blockId,
    version,
    reason: field(formData, "reason") ?? "",
    people,
    now: readClock(stateDir),
  });
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath("/");
  redirect("/");
}
