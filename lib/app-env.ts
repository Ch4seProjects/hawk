import path from "node:path";
import { viewerFrom } from "@/lib/actions";
import { loadFixtures, selectReader, type MessageReader } from "@/lib/ai";
import type { DevContext } from "@/lib/dev";
import { loadPeople } from "@/lib/worker";

// What the app's entry points (Route Handlers, Server Actions, page loaders)
// take from the environment (spec §6, ADR 0035). The caller passes `env` and
// the working directory in; read them on each request, never at import time.

const DEFAULT_STATE_DIR = "data/state";
const DEFAULT_SEED_DIR = "data/seed";
const FIXTURES = "fixtures/readings.json";

type Env = Record<string, string | undefined>;

export type AppDirs = {
  /** `HAWK_SEED_DIR`, default `data/seed`, resolved from `cwd`. */
  seedDir: string;
  /** `HAWK_STATE_DIR`, default `data/state`, resolved from `cwd`. */
  stateDir: string;
};

/** A set, non-empty env value, else the default. */
const orDefault = (value: string | undefined, fallback: string): string =>
  value === undefined || value === "" ? fallback : value;

/** The seed and state folders (spec §6). */
export function appDirs(env: Env, cwd: string): AppDirs {
  return {
    seedDir: path.resolve(cwd, orDefault(env.HAWK_SEED_DIR, DEFAULT_SEED_DIR)),
    stateDir: path.resolve(cwd, orDefault(env.HAWK_STATE_DIR, DEFAULT_STATE_DIR)),
  };
}

/** `HAWK_DEMO` is exactly `true` (spec §6); anything else, including `TRUE` or `1`, is off. */
export function isDemo(env: Env): boolean {
  return env.HAWK_DEMO === "true";
}

/** The AI reader from `HAWK_AI`, with the mock's fixtures at `<cwd>/fixtures/readings.json` (ADR 0031). */
export function appReader(env: Env, cwd: string): MessageReader {
  return selectReader(env, loadFixtures(path.resolve(cwd, FIXTURES)));
}

/**
 * Everything a dev panel step needs for one request: the folders, the reader
 * and the viewer from the `hawk_viewer` cookie value (missing or unknown means
 * Maya, `viewerFrom`).
 */
export function appDevContext(env: Env, cwd: string, viewerCookie: string | undefined): DevContext {
  const { seedDir, stateDir } = appDirs(env, cwd);
  const viewer = viewerFrom(viewerCookie, loadPeople(seedDir));
  return { seedDir, stateDir, reader: appReader(env, cwd), viewerId: viewer.id };
}
