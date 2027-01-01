import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDataDir } from "./crypto";

/**
 * Keeps the SQLite database (and the local encryption key, when no env key is
 * set) in a private GitHub repository. Hosts with an ephemeral filesystem wipe
 * data/ on every redeploy, restart or sleep. With a backup repo configured:
 * - on boot, the database is restored when no local database exists;
 * - while running, changes are saved to GitHub at a fixed interval;
 * - on shutdown, a last best-effort save is made before exit.
 */

interface BackupConfig {
  token: string;
  repo: string;
  branch: string;
  dbPath: string;
  intervalMs: number;
}

const GITHUB_API = process.env.BACKUP_GITHUB_API?.trim() || "https://api.github.com";

function getConfig(): BackupConfig | null {
  const token = process.env.BACKUP_GITHUB_TOKEN?.trim();
  const repo = process.env.BACKUP_GITHUB_REPO?.trim();
  if (!token || !repo) return null;
  if (!/^[^/\s]+\/[^/\s]+$/.test(repo)) return null;
  const rawInterval = Number(process.env.BACKUP_INTERVAL_MS || 120_000);
  const intervalMs =
    Number.isFinite(rawInterval) && rawInterval >= 30_000 ? rawInterval : 120_000;
  return {
    token,
    repo,
    branch: process.env.BACKUP_GITHUB_BRANCH?.trim() || "main",
    dbPath: process.env.BACKUP_GITHUB_PATH?.trim() || "vidpilot.db",
    intervalMs,
  };
}

function encodePath(filePath: string): string {
  return filePath
    .split("/")
    .filter((part) => part.length > 0)
    .map((part) => encodeURIComponent(part))
    .join("/");
}

function fileUrl(cfg: BackupConfig, filePath: string): string {
  return `${GITHUB_API}/repos/${cfg.repo}/contents/${encodePath(filePath)}`;
}

function metaHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "vidpilot-backup",
  };
}

function rawHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github.raw",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "vidpilot-backup",
  };
}

function blobSha(bytes: Buffer): string {
  return createHash("sha1")
    .update(Buffer.concat([Buffer.from(`blob ${bytes.length}\0`), bytes]))
    .digest("hex");
}

function ensureDataDir(): string {
  const dir = getDataDir();
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

export async function restoreFromCloud(): Promise<{
  restored: boolean;
  reason: string;
}> {
  const cfg = getConfig();
  if (!cfg) return { restored: false, reason: "disabled" };

  const dataDir = ensureDataDir();
  const localDb = path.join(dataDir, "vidpilot.db");
  // Treat a missing, empty or corrupt local database as "needs restore".
  // Hosts with an ephemeral disk sometimes leave a zero-byte or partial file.
  let needsRestore = !existsSync(localDb);
  if (!needsRestore) {
    try {
      const size = statSync(localDb).size;
      if (size < 100) needsRestore = true;
      else {
        const header = readFileSync(localDb).subarray(0, 16);
        if (header.toString("utf8") !== "SQLite format 3\u0000") needsRestore = true;
      }
    } catch {
      needsRestore = true;
    }
  }
  if (!needsRestore) return { restored: false, reason: "local-exists" };

  try {
    const url = `${fileUrl(cfg, cfg.dbPath)}?ref=${encodeURIComponent(cfg.branch)}`;
    const res = await fetch(url, {
      headers: rawHeaders(cfg.token),
      cache: "no-store",
    });
    if (res.status === 404) return { restored: false, reason: "no-backup" };
    if (!res.ok) {
      throw new Error(`GitHub backup download failed (${res.status})`);
    }
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length === 0) return { restored: false, reason: "empty-backup" };

    for (const suffix of ["-wal", "-shm"]) {
      rmSync(`${localDb}${suffix}`, { force: true });
    }
    writeFileSync(localDb, bytes);

    const envKey =
      process.env.APP_ENCRYPTION_KEY?.trim() ||
      process.env.AUTH_SECRET?.trim();
    const keyFile = path.join(dataDir, ".encryption-key");
    if (!envKey && !existsSync(keyFile)) {
      const keyRes = await fetch(
        `${fileUrl(cfg, `${cfg.dbPath}.key`)}?ref=${encodeURIComponent(cfg.branch)}`,
        { headers: rawHeaders(cfg.token), cache: "no-store" },
      );
      if (keyRes.ok) {
        const key = (await keyRes.text()).trim();
        if (key) {
          writeFileSync(keyFile, key, { mode: 0o600 });
          try {
            chmodSync(keyFile, 0o600);
          } catch {
            // Best effort on filesystems without POSIX permissions.
          }
        }
      }
    }

    return { restored: true, reason: "restored" };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[backup] Restore failed:", message);
    return { restored: false, reason: "error" };
  }
}

async function uploadFileIfChanged(
  cfg: BackupConfig,
  filePath: string,
  bytes: Buffer,
  message: string,
): Promise<boolean> {
  const url = fileUrl(cfg, filePath);
  const sha = blobSha(bytes);
  const metaRes = await fetch(url, {
    headers: metaHeaders(cfg.token),
    cache: "no-store",
  });
  let existingSha: string | undefined;
  if (metaRes.ok) {
    const meta = (await metaRes.json()) as { sha?: string; type?: string };
    if (meta.type === "file") existingSha = meta.sha;
    if (existingSha === sha) return false;
  } else if (metaRes.status !== 404) {
    throw new Error(`GitHub lookup failed (${metaRes.status})`);
  }

  const putRes = await fetch(url, {
    method: "PUT",
    headers: {
      ...metaHeaders(cfg.token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      message,
      content: bytes.toString("base64"),
      branch: cfg.branch,
      ...(existingSha ? { sha: existingSha } : {}),
    }),
  });
  if (!putRes.ok) {
    const detail = await putRes.text().catch(() => "");
    throw new Error(
      `GitHub upload failed (${putRes.status}): ${detail.slice(0, 200)}`,
    );
  }
  return true;
}

let inFlight = false;
let lastLoggedError = "";
let lastBackupStamp = "";

function fileStamp(filePath: string): string {
  try {
    const stat = statSync(filePath);
    return `${Math.trunc(stat.mtimeMs)}:${stat.size}`;
  } catch {
    return "-";
  }
}

/** Fingerprint of the database, WAL and local encryption key files. */
function currentStamp(): string {
  const dataDir = getDataDir();
  const dbFile = path.join(dataDir, "vidpilot.db");
  return [
    fileStamp(dbFile),
    fileStamp(`${dbFile}-wal`),
    fileStamp(path.join(dataDir, ".encryption-key")),
  ].join("|");
}

/** Saves a consistent SQLite snapshot and the encryption key to GitHub. */
export async function backupNow(reason = "manual"): Promise<boolean> {
  const cfg = getConfig();
  if (!cfg || inFlight) return false;
  if (reason === "interval" && currentStamp() === lastBackupStamp) return false;
  inFlight = true;
  const stamp = currentStamp();

  const snapshot = path.join(
    tmpdir(),
    `vidpilot-backup-${process.pid}-${Date.now()}.db`,
  );
  try {
    rmSync(snapshot, { force: true });
    const { getDb } = await import("./db");
    getDb().exec(`VACUUM INTO '${snapshot.replace(/'/g, "''")}'`);
    const bytes = readFileSync(snapshot);

    if (bytes.length > 90 * 1024 * 1024) {
      throw new Error(
        `Database is ${Math.round(bytes.length / (1024 * 1024))} MB; GitHub file limit is 100 MB.`,
      );
    }

    const changed = await uploadFileIfChanged(
      cfg,
      cfg.dbPath,
      bytes,
      `VidPilot backup (${reason})`,
    );

    const envKey =
      process.env.APP_ENCRYPTION_KEY?.trim() ||
      process.env.AUTH_SECRET?.trim();
    const keyFile = path.join(getDataDir(), ".encryption-key");
    if (!envKey && existsSync(keyFile)) {
      const key = readFileSync(keyFile, "utf8").trim();
      if (key) {
        await uploadFileIfChanged(
          cfg,
          `${cfg.dbPath}.key`,
          Buffer.from(key, "utf8"),
          `VidPilot encryption key (${reason})`,
        );
      }
    }

    lastBackupStamp = stamp;
    if (changed) {
      console.log(`[backup] Saved database to GitHub (${cfg.repo}) (${reason}).`);
    }
    lastLoggedError = "";
    return changed;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message !== lastLoggedError) {
      console.warn("[backup] Backup failed:", message);
      lastLoggedError = message;
    }
    return false;
  } finally {
    rmSync(snapshot, { force: true });
    inFlight = false;
  }
}

let timer: ReturnType<typeof setInterval> | null = null;
let kickoff: ReturnType<typeof setTimeout> | null = null;

export function startCloudBackup(): void {
  const cfg = getConfig();
  if (!cfg || timer) return;
  kickoff = setTimeout(() => {
    void backupNow("startup");
  }, 15_000);
  kickoff.unref?.();
  timer = setInterval(() => {
    void backupNow("interval");
  }, cfg.intervalMs);
  timer.unref?.();
  console.log(
    `[backup] GitHub database backup is on (${cfg.repo}, every ${Math.round(cfg.intervalMs / 1000)}s).`,
  );
}

export function stopCloudBackup(): void {
  if (timer) clearInterval(timer);
  if (kickoff) clearTimeout(kickoff);
  timer = null;
  kickoff = null;
}
