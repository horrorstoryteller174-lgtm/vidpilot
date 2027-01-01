"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, FileVideo, UploadCloud, X } from "lucide-react";

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function VideoUploadForm({ channelId }: { channelId: string }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [topic, setTopic] = useState("");
  const [phase, setPhase] = useState<"idle" | "uploading" | "processing">("idle");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const busy = phase !== "idle";

  const pickFile = (next: File | null) => {
    setError(null);
    if (!next) {
      setFile(null);
      return;
    }
    const allowed = /\.(mp4|mov|m4v|webm|mkv|avi)$/i.test(next.name);
    if (!next.type.startsWith("video/") && !allowed) {
      setError("Choose a video file: MP4, MOV, M4V, WebM, MKV or AVI.");
      return;
    }
    setFile(next);
  };

  const upload = () => {
    if (!file || busy) return;
    setError(null);
    setProgress(0);
    setPhase("uploading");

    const params = new URLSearchParams({
      channelId,
      filename: file.name,
      topic: topic.trim(),
    });
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/upload?${params.toString()}`);
    xhr.setRequestHeader("Content-Type", "application/octet-stream");
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        setProgress(Math.round((event.loaded / event.total) * 100));
      }
    };
    xhr.onload = () => {
      try {
        const data = JSON.parse(xhr.responseText) as { jobId?: string; error?: string };
        if (xhr.status >= 200 && xhr.status < 300 && data.jobId) {
          setPhase("processing");
          setProgress(100);
          router.push(`/pipeline/${data.jobId}?notice=uploaded`);
          return;
        }
        setError(data.error || "The upload failed. Try again.");
      } catch {
        setError("The upload failed. Try again.");
      }
      setPhase("idle");
    };
    xhr.onerror = () => {
      setError("Network error during upload. Check your connection and try again.");
      setPhase("idle");
    };
    xhr.onabort = () => {
      setError("The upload was cancelled.");
      setPhase("idle");
    };
    xhr.send(file);
  };

  return (
    <div className="space-y-3.5">
      <input
        ref={inputRef}
        id={`upload-video-${channelId}`}
        type="file"
        accept="video/*,.mp4,.mov,.m4v,.webm,.mkv,.avi"
        className="sr-only"
        disabled={busy}
        onChange={(event) => pickFile(event.target.files?.[0] ?? null)}
      />

      {file ? (
        <div className="flex items-center gap-3 rounded-2xl border border-line bg-[#fbf9f4] px-3.5 py-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-lime-soft text-forest">
            <FileVideo size={18} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold">{file.name}</p>
            <p className="mt-0.5 text-[11px] text-muted">{formatSize(file.size)}</p>
          </div>
          {!busy ? (
            <button
              type="button"
              onClick={() => {
                pickFile(null);
                if (inputRef.current) inputRef.current.value = "";
              }}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-black/[0.05] hover:text-ink"
              aria-label="Remove selected video"
            >
              <X size={15} />
            </button>
          ) : null}
        </div>
      ) : (
        <label
          htmlFor={`upload-video-${channelId}`}
          className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line-strong bg-[#fbf9f4] px-4 py-6 text-center transition-colors hover:border-forest/35 hover:bg-[#f7f5ee]"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            if (!busy) pickFile(event.dataTransfer.files?.[0] ?? null);
          }}
        >
          <span className="grid h-11 w-11 place-items-center rounded-full bg-lime-soft text-forest">
            <UploadCloud size={20} />
          </span>
          <span className="text-[13px] font-semibold">
            Choose a screen recording, or drop it here
          </span>
          <span className="text-[11px] leading-relaxed text-muted">
            MP4, MOV, M4V, WebM, MKV or AVI · no size limit
          </span>
        </label>
      )}

      <div>
        <label className="field-label" htmlFor={`upload-topic-${channelId}`}>
          Video topic or title <span className="normal-case tracking-normal text-muted/70">(optional)</span>
        </label>
        <input
          id={`upload-topic-${channelId}`}
          className="input"
          value={topic}
          onChange={(event) => setTopic(event.target.value)}
          placeholder="e.g. Stickman Party 2 3 4 Go gameplay"
          maxLength={100}
          disabled={busy}
        />
        <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
          Leave it empty and VidPilot uses the file name and your channel niche.
        </p>
      </div>

      {phase !== "idle" ? (
        <div className="rounded-2xl border border-line bg-[#f8f6f0] px-3.5 py-3">
          <div className="flex items-center justify-between gap-3 text-[11px] font-medium">
            <span className="text-ink">
              {phase === "uploading" ? "Uploading recording" : "Starting auto-montage"}
            </span>
            <span className="tabular-nums text-muted">{progress}%</span>
          </div>
          <div className="progress-track mt-2" aria-hidden="true">
            <div
              className="progress-bar shimmer"
              style={{ width: `${Math.max(4, progress)}%` }}
            />
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-muted">
            Keep this page open until the upload finishes. After that VidPilot edits the
            video on the server and keeps it in Ready.
          </p>
        </div>
      ) : null}

      {error ? (
        <div
          className="flex items-start gap-2 rounded-2xl bg-danger-soft px-3.5 py-3 text-xs leading-relaxed text-[#913928]"
          role="alert"
        >
          <CircleAlert size={15} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <button
          type="button"
          className="btn btn-primary w-full sm:w-auto"
          disabled={!file || busy}
          onClick={upload}
        >
          <UploadCloud size={15} />
          {phase === "uploading"
            ? "Uploading…"
            : phase === "processing"
              ? "Starting…"
              : "Upload & auto-edit"}
        </button>
        <p className="text-[11px] leading-relaxed text-muted">
          VidPilot edits the video (music, text, effects, green-screen hook) and keeps
          the finished 4:00–6:00 videos in Ready. Nothing uploads until you press upload.
        </p>
      </div>
    </div>
  );
}
