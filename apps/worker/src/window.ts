import { DelayedError, type Job } from "bullmq";

// A productive window may continue without consuming a failure attempt.
// Cap continuations independently of lock contention and BullMQ's retry count.
const MAX_CONTINUATIONS = 32;
export async function reviewWindow(
  job: Pick<Job, "progress" | "updateProgress" | "moveToDelayed">,
  token: string | undefined,
  timeoutMs: number,
  run: (signal: AbortSignal, progress: () => void) => Promise<void>,
) {
  const count = typeof job.progress === "number" ? job.progress : 0;
  const started = Date.now();
  const deadline = AbortSignal.timeout(timeoutMs);
  const pause = new AbortController();
  const signal = AbortSignal.any([deadline, pause.signal]);
  let progressed = false;
  try {
    await run(signal, () => {
      progressed = true;
      // Leave room for a provider timeout before starting another paid call.
      const margin = Math.min(26_000, timeoutMs / 4);
      if (
        count < MAX_CONTINUATIONS &&
        Date.now() - started >= timeoutMs - margin
      )
        pause.abort();
    });
  } catch (error) {
    if (!signal.aborted || !progressed || count >= MAX_CONTINUATIONS)
      throw error;
    await job.updateProgress(count + 1);
    await job.moveToDelayed(Date.now() + 1000, token);
    throw new DelayedError();
  }
}
