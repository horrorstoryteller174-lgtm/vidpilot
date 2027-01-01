import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import type { ReadableStream as NodeWebReadableStream } from "node:stream/web";
import { pipeline } from "node:stream/promises";
import { getMediaDir, randomToken } from "@/lib/crypto";
import { createUploadJob } from "@/lib/pipeline";
import { tick } from "@/lib/worker";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_EXTENSIONS = new Set([".mp4", ".mov", ".m4v", ".webm", ".mkv", ".avi"]);

function jsonError(message: string, status: number): Response {
  return Response.json({ ok: false, error: message }, { status });
}

export async function POST(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const channelId = (url.searchParams.get("channelId") ?? "").trim();
  const topic = (url.searchParams.get("topic") ?? "").trim().slice(0, 100);
  const filename = (url.searchParams.get("filename") ?? "").trim().slice(0, 200);

  if (!channelId) return jsonError("Pick a channel first.", 400);
  if (!filename) return jsonError("The uploaded file has no name.", 400);
  const ext = path.extname(filename).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return jsonError("Unsupported file type. Upload MP4, MOV, M4V, WebM, MKV or AVI.", 415);
  }
  if (!request.body) return jsonError("The upload was empty.", 400);

  // The file is streamed straight to disk with no size limit. Disk space is
  // the only practical bound; YouTube accepts files up to 256 GB.
  const incomingDir = path.join(getMediaDir(), "_incoming");
  await mkdir(incomingDir, { recursive: true });
  const tempPath = path.join(incomingDir, `${randomToken(12)}${ext}`);

  let bytes = 0;
  const hasher = createHash("sha256");
  const counter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      bytes += chunk.length;
      hasher.update(chunk);
      callback(null, chunk);
    },
  });

  try {
    await pipeline(
      Readable.fromWeb(request.body as unknown as NodeWebReadableStream<Uint8Array>),
      counter,
      createWriteStream(tempPath),
    );
  } catch {
    await rm(tempPath, { force: true }).catch(() => undefined);
    return jsonError("The upload was interrupted. Try again.", 400);
  }

  if (bytes < 1000) {
    await rm(tempPath, { force: true }).catch(() => undefined);
    return jsonError("The uploaded file is empty.", 400);
  }

  const sourceHash = hasher.digest("hex");
  try {
    const { jobIds } = await createUploadJob({ channelId, tempPath, filename, topic, sourceHash });
    console.log(`[upload] Created jobs ${jobIds.join(", ")} for ${filename}.`);
    void tick().catch((error) => {
      console.warn("[upload] Could not start the worker immediately:", error);
    });
    return Response.json({ ok: true, jobId: jobIds[0], jobIds, count: jobIds.length });
  } catch (error) {
    await rm(tempPath, { force: true }).catch(() => undefined);
    const message =
      error instanceof Error ? error.message : "Could not start the auto-montage.";
    return jsonError(message.slice(0, 400), 400);
  }
}
