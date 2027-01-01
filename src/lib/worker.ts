import {
  claimNextQueued,
  enqueueDueJobs,
  recoverStaleJobs,
  runJob,
} from "./pipeline";
import { syncAllConnectedChannels } from "./analytics";

interface WorkerState {
  started: boolean;
  ticking: boolean;
  running: Set<string>;
  timer: ReturnType<typeof setInterval> | null;
  syncTimer: ReturnType<typeof setInterval> | null;
  bootTimer: ReturnType<typeof setTimeout> | null;
}

const globalWorker = globalThis as unknown as {
  __vidpilotWorker?: WorkerState;
};

function state(): WorkerState {
  if (!globalWorker.__vidpilotWorker) {
    globalWorker.__vidpilotWorker = {
      started: false,
      ticking: false,
      running: new Set<string>(),
      timer: null,
      syncTimer: null,
      bootTimer: null,
    };
  }
  return globalWorker.__vidpilotWorker;
}

function unrefTimer(timer: unknown): void {
  (timer as { unref?: () => void })?.unref?.();
}

function maxConcurrent(): number {
  // Free hosting has one shared CPU and 512 MB RAM, so edits run one at a time.
  const value = Number(process.env.WORKER_CONCURRENCY || 1);
  return Number.isFinite(value) && value > 0 ? Math.min(4, Math.trunc(value)) : 1;
}

/**
 * Enqueues due scheduled videos and starts queued jobs without blocking the
 * caller. Safe to call repeatedly; overlapping ticks are ignored.
 */
export async function tick(now = Date.now()): Promise<{
  enqueued: number;
  started: string[];
}> {
  const worker = state();
  if (worker.ticking) return { enqueued: 0, started: [] };
  worker.ticking = true;
  const started: string[] = [];
  let enqueued = 0;

  try {
    // Detects jobs left running by a crash or restart without a live heartbeat.
    recoverStaleJobs(now);
    enqueued = enqueueDueJobs(now);
    while (worker.running.size < maxConcurrent()) {
      const jobId = claimNextQueued(now);
      if (!jobId) break;
      worker.running.add(jobId);
      started.push(jobId);
      void runJob(jobId)
        .catch((error) => {
          console.error(`[worker] Unhandled job error for ${jobId}:`, error);
        })
        .finally(() => {
          worker.running.delete(jobId);
        });
    }
  } catch (error) {
    console.error("[worker] Tick failed:", error);
  } finally {
    worker.ticking = false;
  }

  return { enqueued, started };
}

export function startWorker(): void {
  const worker = state();
  if (worker.started) return;
  worker.started = true;

  try {
    const recovered = recoverStaleJobs();
    if (recovered > 0) {
      console.log(`[worker] Marked ${recovered} interrupted job(s) for retry.`);
    }
  } catch (error) {
    console.error("[worker] Could not check for interrupted jobs:", error);
  }

  const interval = Number(process.env.WORKER_INTERVAL_MS || 4_000);
  worker.timer = setInterval(() => {
    void tick();
  }, Number.isFinite(interval) && interval >= 1_000 ? interval : 4_000);
  unrefTimer(worker.timer);

  void tick();

  worker.syncTimer = setInterval(
    () => {
      void syncAllConnectedChannels().catch((error) => {
        console.warn("[worker] Analytics sync pass failed:", error);
      });
    },
    15 * 60 * 1000,
  );
  unrefTimer(worker.syncTimer);

  worker.bootTimer = setTimeout(() => {
    void syncAllConnectedChannels().catch(() => undefined);
  }, 20_000);
  unrefTimer(worker.bootTimer);

  console.log("[worker] Autopilot worker is running.");
}

export function workerStatus(): { started: boolean; running: number } {
  const worker = state();
  return { started: worker.started, running: worker.running.size };
}
