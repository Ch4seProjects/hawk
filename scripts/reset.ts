// npm run reset: restore data/state from data/seed and set the clock to the start of the week.
import path from "node:path";
import { resetState, SIM_START } from "@/lib/state";

const SEED = "data/seed";
const STATE = "data/state";

resetState({
  seedDir: path.resolve(process.cwd(), SEED),
  stateDir: path.resolve(process.cwd(), STATE),
  start: SIM_START,
});
console.log(`reset: ${STATE} restored from ${SEED}, clock at ${SIM_START}`);
