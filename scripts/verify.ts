// npm run verify: replay every answer-key slot in a temporary state folder and compare it with
// docs/answer-key.json (spec §10, §12, ADR 0034). Prints one PASS/FAIL row per slot and a summary;
// exits 1 on any mismatch or error. data/state is never touched.
import path from "node:path";
import { runVerifyCli } from "@/lib/verify";

const SEED = "data/seed";
const KEY = "docs/answer-key.json";
const FIXTURES = "fixtures/readings.json";

runVerifyCli({
  seedDir: path.resolve(process.cwd(), SEED),
  keyPath: path.resolve(process.cwd(), KEY),
  fixturesPath: path.resolve(process.cwd(), FIXTURES),
  env: process.env,
})
  .then(({ lines, exitCode }) => {
    for (const line of lines) console.log(line);
    process.exitCode = exitCode;
  })
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
