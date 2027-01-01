import { writeFile } from "node:fs/promises";
import { getPixazoApiKey, isPixazoConfigured } from "./credentials";

const DEFAULT_GATEWAY = "https://gateway.pixazo.ai";

function getGateway(): string {
  return (process.env.PIXAZO_GATEWAY_URL || DEFAULT_GATEWAY).replace(/\/+$/, "");
}

function getVideoPath(): string {
  return (process.env.PIXAZO_VIDEO_PATH || "magi-2/v1/text-to-video").replace(
    /^\/+|\/+$/g,
    "",
  );
}

function getApiKey(): string {
  const key = getPixazoApiKey();
  if (!key) {
    throw new Error(
      "Pixazo is not configured. Add your Pixazo API key in Channels → Setup.",
    );
  }
  return key;
}

export interface PixazoSubmission {
  requestId: string;
  raw: Record<string, unknown>;
}

export async function submitVideo(input: {
  prompt: string;
  duration: number;
  aspectRatio: "16:9" | "9:16";
}): Promise<PixazoSubmission> {
  if (!isPixazoConfigured()) getApiKey();
  const url = `${getGateway()}/${getVideoPath()}`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Ocp-Apim-Subscription-Key": getApiKey(),
    },
    body: JSON.stringify({
      prompt: input.prompt,
      duration: Math.max(4, Math.min(30, Math.round(input.duration))),
      aspect_ratio: input.aspectRatio,
      resolution: "1080p",
      generate_audio: true,
    }),
    cache: "no-store",
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // The error below includes the response text.
  }
  if (!res.ok) {
    const detail =
      (typeof data.error === "string" && data.error) ||
      (typeof data.message === "string" && data.message) ||
      text.slice(0, 300) ||
      res.statusText;
    if (res.status === 402) {
      throw new Error("Pixazo declined the render: insufficient balance on the API key.");
    }
    throw new Error(`Pixazo could not start the render (${res.status}): ${detail}`);
  }

  const requestId =
    typeof data.request_id === "string"
      ? data.request_id
      : typeof data.requestId === "string"
        ? data.requestId
        : typeof data.id === "string"
          ? data.id
          : "";
  if (!requestId) {
    throw new Error("Pixazo did not return a request id.");
  }
  return { requestId, raw: data };
}

export async function waitForVideo(
  requestId: string,
  options: {
    timeoutMs?: number;
    intervalMs?: number;
    onStatus?: (status: string) => void;
  } = {},
): Promise<{ mediaUrl: string; status: string }> {
  if (!isPixazoConfigured()) getApiKey();
  const timeoutMs = options.timeoutMs ?? 15 * 60 * 1000;
  const intervalMs =
    options.intervalMs ?? Number(process.env.PIXAZO_POLL_MS || 10_000);
  const started = Date.now();
  const pollUrl = `${getGateway()}/v2/requests/status/${encodeURIComponent(requestId)}`;

  while (Date.now() - started < timeoutMs) {
    const res = await fetch(pollUrl, {
      headers: { "Ocp-Apim-Subscription-Key": getApiKey() },
      cache: "no-store",
    });
    const text = await res.text();
    let data: {
      status?: string;
      error?: string | null;
      output?: { media_url?: string | string[] | null } | null;
    } = {};
    try {
      data = JSON.parse(text) as typeof data;
    } catch {
      // Keep the loop going on a malformed poll response.
    }
    if (!res.ok && res.status !== 202) {
      throw new Error(
        `Pixazo status check failed (${res.status}): ${text.slice(0, 240) || res.statusText}`,
      );
    }

    const status = String(data.status || "").toUpperCase();
    if (status) options.onStatus?.(status);

    if (status === "COMPLETED") {
      const media = data.output?.media_url;
      const mediaUrl = Array.isArray(media) ? media[0] : media;
      if (!mediaUrl) {
        throw new Error("Pixazo finished the render but returned no video URL.");
      }
      return { mediaUrl, status };
    }
    if (["ERROR", "FAILED", "UNRECOVERABLE", "CANCELLED"].includes(status)) {
      throw new Error(
        `Pixazo render failed: ${data.error || "the model could not finish this scene"}`,
      );
    }

    await sleep(intervalMs);
  }

  throw new Error(
    "Pixazo render timed out after 15 minutes. The job can be retried from the pipeline.",
  );
}

export async function downloadToFile(
  url: string,
  destination: string,
): Promise<number> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`Could not download the rendered clip (${res.status}).`);
  }
  const buffer = Buffer.from(await res.arrayBuffer());
  if (buffer.length < 1_000) {
    throw new Error("The rendered clip download was empty.");
  }
  await writeFile(destination, buffer);
  return buffer.length;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
