// POST /api/dev/reset (spec §10, ADR 0035): restore the state from the seed, clock to SIM_START.
// A thin layer over lib/dev.ts; 404 unless HAWK_DEMO is exactly "true", read per request.
import { appDirs, isDemo } from "@/lib/app-env";
import { reset } from "@/lib/dev";

export async function POST(request: Request): Promise<Response> {
  void request; // Reset needs nothing from the request; the parameter keeps the Route Handler signature.
  if (!isDemo(process.env)) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json(await reset(appDirs(process.env, process.cwd())));
}
