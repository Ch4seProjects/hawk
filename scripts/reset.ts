// npm run reset: restore data/state from data/seed and set the clock to the start of the week.
// Stub (Milestone 0): only makes sure data/state exists so `docker compose up` can start.
// The seed copy and clock reset arrive in Milestone 1.
import { mkdirSync } from "node:fs";

mkdirSync("data/state", { recursive: true });
console.log("reset: data/state ready (seed copy arrives in Milestone 1)");
