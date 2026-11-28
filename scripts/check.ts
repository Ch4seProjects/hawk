// npm run check -- --at <ISO>: set the simulated clock (optional) and run one worker check (spec §10, ADR 0033).
import path from "node:path";
import { runCheckCli } from "@/lib/check-cli";

const SEED = "data/seed";
const STATE = "data/state";
const FIXTURES = "fixtures/readings.json";

runCheckCli({
  argv: process.argv.slice(2),
  seedDir: path.resolve(process.cwd(), SEED),
  stateDir: path.resolve(process.cwd(), STATE),
  fixturesPath: path.resolve(process.cwd(), FIXTURES),
  env: process.env,
})
  .then((lines) => {
    for (const line of lines) console.log(line);
  })
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
