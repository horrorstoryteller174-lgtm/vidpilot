import { createServer, type IncomingMessage } from "node:http";
import next from "next";
import { startWorker } from "./src/lib/worker";
import {
  backupNow,
  restoreFromCloud,
  startCloudBackup,
  stopCloudBackup,
} from "./src/lib/cloudBackup";

const dev = process.env.NODE_ENV !== "production";
// Keep native allocator memory fragmentation low on the free 512 MB instance.
process.env.MALLOC_ARENA_MAX = process.env.MALLOC_ARENA_MAX || "2";
const hostname = process.env.HOST || "0.0.0.0";
const port = Number(process.env.PORT || 3000);

function collectTrustedHosts(): string[] {
  const hosts: string[] = [];
  const values = [process.env.NEXT_ALLOWED_DEV_ORIGINS ?? "", process.env.APP_URL ?? ""];
  for (const value of values) {
    for (const entry of value.split(",")) {
      const trimmed = entry.trim();
      if (!trimmed) continue;
      try {
        const url = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`);
        if (url.host && !hosts.includes(url.host)) hosts.push(url.host);
      } catch {
        // Ignore malformed env values.
      }
    }
  }
  return hosts;
}

const trustedHosts = collectTrustedHosts();

function firstHeader(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  return (raw ?? "").split(",")[0].trim();
}

function isLocalHost(host: string): boolean {
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);
}

/**
 * Preview and reverse-proxy setups can forward an internal upstream host while
 * the browser still uses the public hostname. When the public host is in our
 * trusted list, make Next see that same public host. This keeps Server Action
 * origin checks, redirects and OAuth callback URLs correct behind the proxy.
 */
function normalizeProxyHeaders(req: IncomingMessage): void {
  if (trustedHosts.length === 0) return;
  const forwardedProto = firstHeader(req.headers["x-forwarded-proto"]) || (isLocalHost(firstHeader(req.headers.host)) ? "http" : "https");
  const candidates = [
    { value: firstHeader(req.headers.origin), hasScheme: true },
    { value: firstHeader(req.headers.host), hasScheme: false },
    { value: firstHeader(req.headers["x-forwarded-host"]), hasScheme: false },
  ];

  for (const candidate of candidates) {
    if (!candidate.value) continue;
    try {
      const url = new URL(
        candidate.hasScheme || candidate.value.includes("://")
          ? candidate.value
          : `http://${candidate.value}`,
      );
      if (trustedHosts.includes(url.host)) {
        req.headers["x-forwarded-host"] = url.host;
        req.headers["x-forwarded-proto"] = candidate.hasScheme
          ? url.protocol.replace(":", "")
          : forwardedProto;
        return;
      }
    } catch {
      // Try the next header.
    }
  }

  // No header carries the public host (for example a plain page GET behind a
  // proxy that rewrites Host). Keep local browsing local; otherwise use the
  // first trusted preview host.
  const currentHost = firstHeader(req.headers["x-forwarded-host"]) || firstHeader(req.headers.host);
  if (currentHost && !isLocalHost(currentHost)) {
    req.headers["x-forwarded-host"] = trustedHosts[0];
    req.headers["x-forwarded-proto"] = forwardedProto;
  }
}

const restore = await restoreFromCloud();
if (restore.restored) {
  console.log("[backup] Restored database from GitHub backup.");
} else if (restore.reason === "error") {
  console.warn("[backup] Could not restore the GitHub backup. Starting with local data.");
} else if (restore.reason === "disabled") {
  if (process.env.NODE_ENV === "production") {
    console.warn(
      "[backup] GitHub backup is not configured (BACKUP_GITHUB_TOKEN / BACKUP_GITHUB_REPO). The database will NOT survive a server restart. Set these env vars to enable backup.",
    );
  }
}

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

await app.prepare();

const server = createServer((req, res) => {
  normalizeProxyHeaders(req);
  handle(req, res).catch((error) => {
    console.error("[server] Request failed:", error);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.end("Internal server error");
    }
  });
});

server.on("error", (error) => {
  console.error("[server] Listen error:", error);
  process.exit(1);
});

server.listen(port, hostname, () => {
  console.log(
    `[server] VidPilot is ready on http://localhost:${port} (${dev ? "development" : "production"})`,
  );
  startWorker();
  startCloudBackup();
});

let shuttingDown = false;

function shutdown(signal: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  stopCloudBackup();

  const finish = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5_000).unref();
  };

  void Promise.race([
    backupNow(`shutdown ${signal}`),
    new Promise((resolve) => setTimeout(resolve, 8_000)),
  ]).finally(finish);
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => shutdown(signal));
}
