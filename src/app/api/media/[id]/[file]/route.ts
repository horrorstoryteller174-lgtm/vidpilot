import { readFile } from "node:fs/promises";
import path from "node:path";
import { getMediaDir } from "@/lib/crypto";
import { getJob } from "@/lib/data";

export const dynamic = "force-dynamic";

const ALLOWED_FILES: Record<string, { type: string; ext: string; name: string }> = {
  "video.mp4": { type: "video/mp4", ext: "mp4", name: "video" },
  "thumbnail.jpg": { type: "image/jpeg", ext: "jpg", name: "thumbnail" },
};

function safeFilename(value: string, fallback: string): string {
  const cleaned = value
    .normalize("NFKD")
    .replace(/[^\w\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
  return cleaned || fallback;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string; file: string }> },
) {
  const { id, file } = await context.params;
  const meta = ALLOWED_FILES[file];

  if (!meta || !/^[a-zA-Z0-9_-]+$/.test(id)) {
    return new Response("Not found", { status: 404 });
  }

  const mediaRoot = getMediaDir();
  const filePath = path.join(mediaRoot, id, file);
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(path.resolve(mediaRoot) + path.sep)) {
    return new Response("Not found", { status: 404 });
  }

  let data: Buffer;
  try {
    data = await readFile(filePath);
  } catch {
    return new Response("Not found", { status: 404 });
  }

  const download = new URL(request.url).searchParams.get("download") === "1";
  const baseHeaders: Record<string, string> = {
    "Content-Type": meta.type,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=3600",
  };
  if (download) {
    const job = getJob(id);
    const label = safeFilename(job?.title ?? "", meta.name);
    const filename = `${label}.${meta.ext}`;
    baseHeaders["Content-Disposition"] =
      `attachment; filename="${filename.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
  }

  const total = data.length;
  const range = request.headers.get("range");

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
      if (Number.isFinite(start) && Number.isFinite(end) && start <= end && start < total) {
        const chunk = data.subarray(start, end + 1);
        return new Response(new Uint8Array(chunk), {
          status: 206,
          headers: {
            ...baseHeaders,
            "Content-Length": String(chunk.length),
            "Content-Range": `bytes ${start}-${end}/${total}`,
          },
        });
      }
      return new Response("Range not satisfiable", {
        status: 416,
        headers: { "Content-Range": `bytes */${total}` },
      });
    }
  }

  return new Response(new Uint8Array(data), {
    headers: { ...baseHeaders, "Content-Length": String(total) },
  });
}
