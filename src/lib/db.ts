import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { ensureDir, getDataDir } from "./crypto";

const globalStore = globalThis as unknown as {
  __vidpilotDb?: DatabaseSync;
};

function openDb(): DatabaseSync {
  const dataDir = getDataDir();
  ensureDir(dataDir);
  const db = new DatabaseSync(path.join(dataDir, "vidpilot.db"));
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  migrate(db);
  return db;
}

function migrate(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS channels (
      id TEXT PRIMARY KEY,
      youtube_channel_id TEXT UNIQUE,
      title TEXT NOT NULL,
      handle TEXT,
      description TEXT,
      thumbnail_url TEXT,
      custom_url TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 0,
      token_status TEXT NOT NULL DEFAULT 'ok',
      last_error TEXT,
      access_token_enc TEXT,
      refresh_token_enc TEXT,
      token_expires_at INTEGER,
      scopes TEXT,
      subscriber_count INTEGER NOT NULL DEFAULT 0,
      view_count INTEGER NOT NULL DEFAULT 0,
      video_count INTEGER NOT NULL DEFAULT 0,
      uploads_playlist_id TEXT,
      connected_at INTEGER NOT NULL,
      last_synced_at INTEGER,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS automations (
      channel_id TEXT PRIMARY KEY REFERENCES channels(id) ON DELETE CASCADE,
      enabled INTEGER NOT NULL DEFAULT 0,
      niche TEXT NOT NULL DEFAULT '',
      audience TEXT NOT NULL DEFAULT '',
      tone TEXT NOT NULL DEFAULT 'Cinematic explainer',
      video_format TEXT NOT NULL DEFAULT 'long',
      publish_days TEXT NOT NULL DEFAULT '2,4,6',
      publish_time TEXT NOT NULL DEFAULT '17:00',
      publish_times TEXT NOT NULL DEFAULT '',
      timezone TEXT NOT NULL DEFAULT 'UTC',
      privacy_status TEXT NOT NULL DEFAULT 'public',
      category_id TEXT NOT NULL DEFAULT '27',
      focus_keyword TEXT NOT NULL DEFAULT '',
      made_for_kids INTEGER NOT NULL DEFAULT 0,
      notify_subscribers INTEGER NOT NULL DEFAULT 1,
      next_run_at INTEGER,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY,
      channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      topic TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      tags TEXT NOT NULL DEFAULT '[]',
      scenes TEXT NOT NULL DEFAULT '[]',
      metadata TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'queued',
      progress INTEGER NOT NULL DEFAULT 0,
      stage_label TEXT NOT NULL DEFAULT 'Queued',
      scheduled_for INTEGER NOT NULL,
      privacy_status TEXT NOT NULL DEFAULT 'public',
      format TEXT NOT NULL DEFAULT 'long',
      provider TEXT NOT NULL DEFAULT 'magi-2',
      provider_request_ids TEXT NOT NULL DEFAULT '[]',
      source TEXT NOT NULL DEFAULT 'ai',
      source_path TEXT,
      source_hash TEXT,
      part_index INTEGER NOT NULL DEFAULT 0,
      part_count INTEGER NOT NULL DEFAULT 1,
      part_start REAL NOT NULL DEFAULT 0,
      part_end REAL NOT NULL DEFAULT 0,
      media_path TEXT,
      thumbnail_path TEXT,
      youtube_video_id TEXT,
      youtube_url TEXT,
      duration_seconds INTEGER NOT NULL DEFAULT 0,
      error TEXT,
      attempts INTEGER NOT NULL DEFAULT 0,
      trigger_source TEXT NOT NULL DEFAULT 'manual',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      published_at INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_jobs_channel_created
      ON jobs(channel_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);

    CREATE TABLE IF NOT EXISTS job_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
      stage TEXT NOT NULL,
      message TEXT NOT NULL,
      level TEXT NOT NULL DEFAULT 'info',
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_job_events_job ON job_events(job_id, created_at);

    CREATE TABLE IF NOT EXISTS coach_actions (
      id TEXT PRIMARY KEY,
      channel_id TEXT NOT NULL REFERENCES channels(id) ON DELETE CASCADE,
      action_key TEXT NOT NULL,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      rationale TEXT NOT NULL,
      impact TEXT NOT NULL DEFAULT 'Medium impact',
      status TEXT NOT NULL DEFAULT 'recommended',
      payload TEXT NOT NULL DEFAULT '{}',
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      applied_at INTEGER,
      UNIQUE(channel_id, action_key)
    );

    CREATE TABLE IF NOT EXISTS analytics_cache (
      channel_id TEXT PRIMARY KEY REFERENCES channels(id) ON DELETE CASCADE,
      payload TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS oauth_states (
      state TEXT PRIMARY KEY,
      channel_id TEXT,
      return_to TEXT NOT NULL DEFAULT '/channels',
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
  `);

  const jobColumns = db.prepare("PRAGMA table_info(jobs)").all() as unknown as {
    name: string;
  }[];
  if (!jobColumns.some((column) => column.name === "source")) {
    db.exec("ALTER TABLE jobs ADD COLUMN source TEXT NOT NULL DEFAULT 'ai';");
  }
  if (!jobColumns.some((column) => column.name === "source_path")) {
    db.exec("ALTER TABLE jobs ADD COLUMN source_path TEXT;");
  }
  if (!jobColumns.some((column) => column.name === "source_hash")) {
    db.exec("ALTER TABLE jobs ADD COLUMN source_hash TEXT;");
  }
  if (!jobColumns.some((column) => column.name === "part_index")) {
    db.exec("ALTER TABLE jobs ADD COLUMN part_index INTEGER NOT NULL DEFAULT 0;");
  }
  if (!jobColumns.some((column) => column.name === "part_count")) {
    db.exec("ALTER TABLE jobs ADD COLUMN part_count INTEGER NOT NULL DEFAULT 1;");
  }
  if (!jobColumns.some((column) => column.name === "part_start")) {
    db.exec("ALTER TABLE jobs ADD COLUMN part_start REAL NOT NULL DEFAULT 0;");
  }
  if (!jobColumns.some((column) => column.name === "part_end")) {
    db.exec("ALTER TABLE jobs ADD COLUMN part_end REAL NOT NULL DEFAULT 0;");
  }
  db.exec("CREATE INDEX IF NOT EXISTS idx_jobs_source_hash ON jobs(channel_id, source_hash);");

  const automationColumns = db
    .prepare("PRAGMA table_info(automations)")
    .all() as unknown as { name: string }[];
  if (!automationColumns.some((column) => column.name === "publish_times")) {
    db.exec("ALTER TABLE automations ADD COLUMN publish_times TEXT NOT NULL DEFAULT '';");
  }

  // Remove channels and data from the retired demo mode.
  db.exec("DELETE FROM channels WHERE is_demo = 1;");
}

export function getDb(): DatabaseSync {
  if (!globalStore.__vidpilotDb) {
    globalStore.__vidpilotDb = openDb();
  }
  return globalStore.__vidpilotDb;
}

export function newId(prefix = ""): string {
  return `${prefix}${randomBytes(8).toString("hex")}`;
}

export function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string" || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function getMeta(key: string): string | null {
  const row = getDb().prepare("SELECT value FROM app_meta WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? null;
}

export function setMeta(key: string, value: string): void {
  getDb()
    .prepare(
      "INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .run(key, value);
}
