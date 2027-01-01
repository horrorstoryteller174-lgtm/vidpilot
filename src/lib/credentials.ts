import { getDb, getMeta, setMeta } from "./db";
import { decryptSecret, encryptSecret } from "./crypto";

const KEY_GOOGLE_ID = "google_client_id";
const KEY_GOOGLE_SECRET = "google_client_secret_enc";
const KEY_PIXAZO = "pixazo_api_key_enc";

export type CredentialSource = "app" | "env" | "none";

export interface GoogleCredentials {
  clientId: string;
  clientSecret: string;
  source: CredentialSource;
}

/** Google Client IDs are plain IDs. Strip a pasted URL prefix or extra text around the ID. */
export function normalizeGoogleClientId(value: string): string {
  const trimmed = value.trim();
  const match = /[0-9A-Za-z_-]+\.apps\.googleusercontent\.com/.exec(trimmed);
  if (match) return match[0];
  return trimmed.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
}

export function getSavedGoogleClientId(): string {
  return normalizeGoogleClientId(getMeta(KEY_GOOGLE_ID) ?? "");
}

export function getSavedGoogleSecret(): string {
  return decryptSecret(getMeta(KEY_GOOGLE_SECRET));
}

/** Keys saved in the app win over environment variables. */
export function getGoogleCredentials(): GoogleCredentials {
  const savedId = getSavedGoogleClientId();
  const savedSecret = getSavedGoogleSecret();
  if (savedId && savedSecret) {
    return { clientId: savedId, clientSecret: savedSecret, source: "app" };
  }
  const envId = normalizeGoogleClientId(process.env.GOOGLE_CLIENT_ID ?? "");
  const envSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "";
  if (envId && envSecret) {
    return { clientId: envId, clientSecret: envSecret, source: "env" };
  }
  return { clientId: "", clientSecret: "", source: "none" };
}

export function isGoogleConfigured(): boolean {
  return getGoogleCredentials().source !== "none";
}

export function saveGoogleCredentials(clientId: string, clientSecret: string): void {
  setMeta(KEY_GOOGLE_ID, clientId);
  setMeta(KEY_GOOGLE_SECRET, encryptSecret(clientSecret));
}

export function clearGoogleCredentials(): void {
  getDb()
    .prepare("DELETE FROM app_meta WHERE key IN (?, ?)")
    .run(KEY_GOOGLE_ID, KEY_GOOGLE_SECRET);
}

export function hasSavedPixazoKey(): boolean {
  return Boolean(decryptSecret(getMeta(KEY_PIXAZO)));
}

export function getPixazoApiKey(): string {
  return decryptSecret(getMeta(KEY_PIXAZO)) || process.env.PIXAZO_API_KEY?.trim() || "";
}

export function isPixazoConfigured(): boolean {
  return Boolean(getPixazoApiKey());
}

export function pixazoKeySource(): CredentialSource {
  if (hasSavedPixazoKey()) return "app";
  return process.env.PIXAZO_API_KEY?.trim() ? "env" : "none";
}

export function savePixazoKey(apiKey: string): void {
  setMeta(KEY_PIXAZO, encryptSecret(apiKey));
}

export function clearPixazoKey(): void {
  getDb().prepare("DELETE FROM app_meta WHERE key = ?").run(KEY_PIXAZO);
}
