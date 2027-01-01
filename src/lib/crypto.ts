import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export function getDataDir(): string {
  return process.env.VIDPILOT_DATA_DIR || path.join(process.cwd(), "data");
}

export function ensureDir(dir: string): void {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

export function getMediaDir(): string {
  const dir = path.join(getDataDir(), "media");
  ensureDir(dir);
  return dir;
}

export function randomToken(bytes = 24): string {
  return randomBytes(bytes).toString("hex");
}

function getEncryptionSecret(): string {
  const fromEnv =
    process.env.APP_ENCRYPTION_KEY?.trim() || process.env.AUTH_SECRET?.trim();
  if (fromEnv) return fromEnv;

  const keyPath = path.join(getDataDir(), ".encryption-key");
  ensureDir(getDataDir());
  if (existsSync(keyPath)) {
    return readFileSync(keyPath, "utf8").trim();
  }
  const generated = randomBytes(32).toString("hex");
  writeFileSync(keyPath, generated, { mode: 0o600 });
  try {
    chmodSync(keyPath, 0o600);
  } catch {
    // Best effort on filesystems without POSIX permissions.
  }
  return generated;
}

function getKey(): Buffer {
  return createHash("sha256").update(getEncryptionSecret()).digest();
}

/** Encrypts a secret with AES-256-GCM. Empty input stays empty. */
export function encryptSecret(plain: string | null | undefined): string {
  if (!plain) return "";
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    "v1",
    iv.toString("base64url"),
    tag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(":");
}

export function decryptSecret(payload: string | null | undefined): string {
  if (!payload) return "";
  try {
    const [version, ivRaw, tagRaw, dataRaw] = payload.split(":");
    if (version !== "v1" || !ivRaw || !tagRaw || !dataRaw) return "";
    const decipher = createDecipheriv(
      "aes-256-gcm",
      getKey(),
      Buffer.from(ivRaw, "base64url"),
    );
    decipher.setAuthTag(Buffer.from(tagRaw, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(dataRaw, "base64url")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return "";
  }
}
