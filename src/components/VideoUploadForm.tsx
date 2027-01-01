"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, CircleAlert, FileVideo, UploadCloud, X } from "lucide-react";

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface QueueItem {
  key: string;
  file: File;
  status: "queued" | "uploading" | "done" | "error";
  progress: number;
  error?: string;
  jobId?: string;
  count?: number;
}

const MAX_PARALLEL = 2;

export default function VideoUploadForm({ channelId }: { channelId: string }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const itemsRef = useRef<QueueItem[]>([]);
  const activeRef = useRef(0);
  const [items, setItems] = useState<QueueItem[]>([]);
  const [topic, setTopic] = useState("");
  const [error, setError] = useState<string | null>(null);

  const updateItems = useCallback((updater: (prev: QueueItem[]) => QueueItem[]) => {
    setItems((prev) => {
      const next = updater(prev);
      itemsRef.current = next;
      return next;
    });
  }, []);

  const patchItem = useCallback(
    (key: string, patch: Partial<QueueItem>) => {
      updateItems((prev) =>
        prev.map((item) => (item.key === key ? { ...item, ...patch } : item)),
      );
    },
    [updateItems],
  );

  const addFiles = (list: FileList | null) => {
    setError(null);
    if (!list || list.length === 0) return;
    const allowedExt = /\.(mp4|mov|m4v|webm|mkv|avi)$/i;
    const rejected: string[] = [];
    const accepted: QueueItem[] = [];
    for (const file of Array.from(list)) {
      if (!file.type.startsWith("video/") && !allowedExt.test(file.name)) {
        rejected.push(file.name);
        continue;
      }
      accepted.push({
        key: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        file,
        status: "queued",
        progress: 0,
      });
    }
    if (rejected.length > 0) {
      setError(`Skipped not-video file: ${rejected.join(", ")}. Use MP4, MOV, M4V, WebM, MKV or AVI.`);
    }
    if (accepted.length > 0) {
      updateItems((prev) => [...prev, ...accepted]);
    }
    if (inputRef.current) inputRef.current.value = "";
  };

  const uploadOne = useCallback(
    (item: QueueItem) => {
      activeRef.current += 1;
      patchItem(item.key, { status: "uploading", progress: 0, error: undefined });
      const params = new URLSearchParams({
        channelId,
        filename: item.file.name,
        topic: topic.trim(),
      });
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `/api/upload?${params.toString()}`);
      xhr.setRequestHeader("Content-Type", "application/octet-stream");
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          patchItem(item.key, {
            progress: Math.round((event.loaded / event.total) * 100),
          });
        }
      };
      const finish = () => {
        activeRef.current = Math.max(0, activeRef.current - 1);
        router.refresh();
        // Start the next waiting file, if any.
        window.setTimeout(() => startNext(), 0);
      };
      xhr.onload = () => {
        try {
          const data = JSON.parse(xhr.responseText) as {
            jobId?: string;
            jobIds?: string[];
            count?: number;
            error?: string;
          };
          if (xhr.status >= 200 && xhr.status < 300 && data.jobId) {
            patchItem(item.key, {
              status: "done",
              progress: 100,
              jobId: data.jobId,
              count: data.count ?? data.jobIds?.length ?? 1,
            });
            finish();
            return;
          }
          patchItem(item.key, {
            status: "error",
            error: data.error || "The upload failed. Try again.",
          });
        } catch {
          patchItem(item.key, { status: "error", error: "The upload failed. Try again." });
        }
        finish();
      };
      xhr.onerror = () => {
        patchItem(item.key, {
          status: "error",
          error: "Network error during upload. Check your connection and try again.",
        });
        finish();
      };
      xhr.onabort = () => {
        patchItem(item.key, { status: "error", error: "The upload was cancelled." });
        finish();
      };
      xhr.send(item.file);
    },
    // startNext is stable through the ref below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [channelId, topic, patchItem, router],
  );

  const startNext = useCallback(() => {
    while (activeRef.current < MAX_PARALLEL) {
      const next = itemsRef.current.find((item) => item.status === "queued");
      if (!next) break;
      // Mark it before the async call so it is not picked twice.
      itemsRef.current = itemsRef.current.map((item) =>
        item.key === next.key ? { ...item, status: "uploading" } : item,
      );
      uploadOne(next);
    }
  }, [uploadOne]);

  const startAll = () => {
    startNext();
  };

  const removeItem = (key: string) => {
    updateItems((prev) => prev.filter((item) => item.key !== key || item.status === "uploading"));
  };

  const queuedCount = items.filter((item) => item.status === "queued").length;
  const uploadingCount = items.filter((item) => item.status === "uploading").length;
  const doneCount = items.filter((item) => item.status === "done").length;
  const anyActive = uploadingCount > 0 || queuedCount > 0;

  return (
    <div className="space-y-3.5">
      <input
        ref={inputRef}
        id={`upload-video-${channelId}`}
        type="file"
        accept="video/*,.mp4,.mov,.m4v,.webm,.mkv,.avi"
        multiple
        className="sr-only"
        onChange={(event) => addFiles(event.target.files)}
      />

      <label
        htmlFor={`upload-video-${channelId}`}
        className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-line-strong bg-[#fbf9f4] px-4 py-6 text-center transition-colors hover:border-forest/35 hover:bg-[#f7f5ee]"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          addFiles(event.dataTransfer.files);
        }}
      >
        <span className="grid h-11 w-11 place-items-center rounded-full bg-lime-soft text-forest">
          <UploadCloud size={20} />
        </span>
        <span className="text-[13px] font-semibold">
          Choose screen recordings, or drop them here
        </span>
        <span className="text-[11px] leading-relaxed text-muted">
          Pick 2–3 videos at once · MP4, MOV, M4V, WebM, MKV or AVI · no size limit
        </span>
      </label>

      {items.length > 0 ? (
        <ul className="space-y-2">
          {items.map((item) => (
            <li
              key={item.key}
              className="rounded-2xl border border-line bg-[#fbf9f4] px-3.5 py-3"
            >
              <div className="flex items-center gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-lime-soft text-forest">
                  {item.status === "done" ? <Check size={16} /> : <FileVideo size={16} />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold">{item.file.name}</p>
                  <p className="mt-0.5 text-[11px] text-muted">
                    {formatSize(item.file.size)}
                    {item.status === "uploading" ? ` · uploading ${item.progress}%` : ""}
                    {item.status === "queued" ? " · waiting to upload" : ""}
                    {item.status === "done"
                      ? ` · ${item.count && item.count > 1 ? `${item.count} videos queued for edit` : "queued for background edit"}`
                      : ""}
                    {item.status === "error" ? ` · ${item.error}` : ""}
                  </p>
                </div>
                {item.status === "done" && item.jobId ? (
                  <a
                    href={`/pipeline/${item.jobId}`}
                    className="shrink-0 text-[11px] font-semibold text-forest underline underline-offset-2"
                  >
                    Open
                  </a>
                ) : null}
                {item.status === "queued" || item.status === "error" ? (
                  <button
                    type="button"
                    onClick={() => removeItem(item.key)}
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-black/[0.05] hover:text-ink"
                    aria-label="Remove video from the list"
                  >
                    <X size={15} />
                  </button>
                ) : null}
              </div>
              {item.status === "uploading" ? (
                <div className="progress-track mt-2" aria-hidden="true">
                  <div
                    className="progress-bar shimmer"
                    style={{ width: `${Math.max(4, item.progress)}%` }}
                  />
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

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
        />
        <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
          It is used for all videos in this upload. Leave it empty and VidPilot uses the file name and your channel niche.
        </p>
      </div>

      {anyActive ? (
        <p className="text-[11px] leading-relaxed text-muted">
          Keep this page open while files upload. After the upload finishes you can close it:
          VidPilot edits the videos in the background, one after another.
        </p>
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
          disabled={queuedCount === 0 && uploadingCount === 0}
          onClick={startAll}
        >
          <UploadCloud size={15} />
          {uploadingCount > 0
            ? `Uploading ${uploadingCount}…`
            : queuedCount > 0
              ? `Upload & auto-edit (${queuedCount})`
              : doneCount > 0
                ? "Uploaded"
                : "Upload & auto-edit"}
        </button>
        <p className="text-[11px] leading-relaxed text-muted">
          Pick several videos and upload them together. VidPilot edits them in the background
          (music, text, effects, green-screen hook) and keeps the finished 4:00–6:00 videos in
          Ready. Nothing uploads to YouTube until you press upload.
        </p>
      </div>
    </div>
  );
}
