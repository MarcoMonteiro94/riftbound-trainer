import { checkMatchProgress } from "./match-progress";

const start = Number(process.argv[2]);
const count = Number(process.argv[3]);
if (!Number.isInteger(start) || !Number.isInteger(count)) {
  throw new Error("usage: match-progress-worker.ts <startSeed> <count>");
}
const summary = checkMatchProgress(start, count);
process.stdout.write(JSON.stringify(summary));
if (summary.failures.length > 0) process.exitCode = 1;
