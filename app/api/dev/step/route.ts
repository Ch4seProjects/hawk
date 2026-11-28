// POST /api/dev/step { action: "run" | "skip" | "until", until? } (spec §10, ADR 0035).
// A thin layer over lib/dev.ts; 404 unless HAWK_DEMO is exactly "true", read per request.
import { cookieValue, VIEWER_COOKIE } from "@/lib/actions";
import { appDevContext, isDemo } from "@/lib/app-env";
import { DevStepRequestSchema, NoLiveBlockError, runStep } from "@/lib/dev";

export async function POST(request: Request): Promise<Response> {
  if (!isDemo(process.env)) return Response.json({ error: "Not found" }, { status: 404 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "The body is not valid JSON." }, { status: 400 });
  }
  const parsed = DevStepRequestSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: 'Expected { action: "run" | "skip" } or { action: "until", until: "<…+08:00>" }.' },
      { status: 400 },
    );
  }

  const viewer = cookieValue(request.headers.get("cookie"), VIEWER_COOKIE);
  const ctx = appDevContext(process.env, process.cwd(), viewer);
  try {
    return Response.json(await runStep(ctx, parsed.data));
  } catch (error) {
    if (error instanceof NoLiveBlockError) return Response.json({ error: error.message }, { status: 409 });
    throw error;
  }
}
