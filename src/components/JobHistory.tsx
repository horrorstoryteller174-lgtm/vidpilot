"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight, Download, Trash2 } from "lucide-react";
import StatusChip from "./StatusChip";
import VideoThumb from "./VideoThumb";
import ConfirmDialogButton from "./ConfirmDialogButton";
import { deleteJobAction } from "@/app/actions";
import { jobThumbnailUrl } from "@/lib/format";
import {
  formatDuration,
  formatRunDate,
  relativeTime,
} from "@/lib/schedule";
import type { Job } from "@/lib/types";

type Filter = "all" | "ready" | "failed";

export default function JobHistory({ jobs }: { jobs: Job[] }) {
  const [filter, setFilter] = useState<Filter>("all");
  const sorted = [...jobs].sort((a, b) => b.createdAt - a.createdAt);
  const isReady = (job: Job) =>
    (job.status === "ready" || job.status === "published") && Boolean(job.mediaPath);
  const counts: Record<Filter, number> = {
    all: sorted.length,
    ready: sorted.filter(isReady).length,
    failed: sorted.filter((job) => job.status === "failed").length,
  };
  const visible = sorted.filter((job) => {
    if (filter === "all") return true;
    if (filter === "ready") return isReady(job);
    return job.status === "failed";
  });

  const tabs: { key: Filter; label: string }[] = [
    { key: "all", label: "All videos" },
    { key: "ready", label: "Ready to download" },
    { key: "failed", label: "Failed" },
  ];

  return (
    <div>
      <div className="no-scrollbar flex gap-1.5 overflow-x-auto rounded-full bg-[#f0ede4] p-1">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilter(tab.key)}
            aria-pressed={filter === tab.key}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-[12px] font-semibold transition-all ${
              filter === tab.key
                ? "bg-surface text-ink shadow-sm"
                : "text-muted hover:text-ink"
            }`}
          >
            {tab.label}
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                filter === tab.key ? "bg-lime-soft text-forest" : "bg-black/[0.05] text-muted"
              }`}
            >
              {counts[tab.key]}
            </span>
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <div className="mt-5 rounded-2xl border border-dashed border-line-strong px-5 py-10 text-center">
          <p className="font-display text-[1.35rem]">
            {filter === "failed" ? "No failed edits. Nice." : filter === "ready" ? "No finished videos yet." : "No videos yet."}
          </p>
          <p className="mx-auto mt-1.5 max-w-sm text-xs leading-relaxed text-muted">
            {filter === "all"
              ? "Upload a recording above. The finished video and thumbnail will appear here for download."
              : "Switch tabs to see the rest of the studio."}
          </p>
        </div>
      ) : (
        <div className="mt-2 -mx-1.5">
          {visible.map((job) => {
            const active =
              job.status === "queued" ||
              job.status === "scripting" ||
              job.status === "generating" ||
              job.status === "uploading";
            const ready = isReady(job);
            const timezone = "UTC";
            return (
              <div
                key={job.id}
                className="group flex items-center gap-2 rounded-2xl px-2 py-3 transition-colors hover:bg-[#f7f4ed] sm:gap-3"
              >
                <Link
                  href={`/pipeline/${job.id}`}
                  className="flex min-w-0 flex-1 items-center gap-3 sm:gap-4"
                >
                  <div className="w-[86px] shrink-0 sm:w-[112px]">
                    <VideoThumb
                      title={job.title}
                      seed={job.id}
                      format={job.format}
                      imageUrl={jobThumbnailUrl(job)}
                      className="aspect-video w-full rounded-xl"
                      compact
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusChip status={job.status} />
                      <span className="text-[11px] text-muted">
                        {job.format === "short" ? "Shorts" : "Long-form"}
                        {job.partCount > 1 ? ` · Part ${job.partIndex + 1}/${job.partCount}` : ""}
                      </span>
                    </div>
                    <p className="mt-1.5 line-clamp-1 text-[14px] font-medium tracking-[-0.01em] group-hover:underline group-hover:underline-offset-4">
                      {job.title}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted">
                      {job.status === "failed"
                        ? `Stopped ${relativeTime(job.updatedAt)}`
                        : ready
                          ? "Ready — download video and thumbnail"
                          : `Started ${relativeTime(job.createdAt)}`}
                      <span className="mx-1.5 opacity-40">·</span>
                      {job.durationSeconds > 0 ? formatDuration(job.durationSeconds) : "—"}
                      {job.status === "failed" && job.error ? (
                        <>
                          <span className="mx-1.5 opacity-40">·</span>
                          <span className="text-danger">Needs attention</span>
                        </>
                      ) : null}
                    </p>
                  </div>
                  <div className="hidden shrink-0 text-right md:block">
                    <p className="text-xs font-medium text-ink-soft">
                      {formatRunDate(job.createdAt, timezone)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-muted">
                      {job.status === "failed"
                        ? "Open to retry"
                        : ready
                          ? "Ready to download"
                          : "View details"}
                    </p>
                  </div>
                  <ChevronRight
                    size={16}
                    className="shrink-0 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-ink"
                  />
                </Link>
                {ready ? (
                  <a
                    href={`/api/media/${job.id}/video.mp4?download=1`}
                    download
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-lime-soft hover:text-forest"
                    aria-label="Download video"
                    title="Download video"
                  >
                    <Download size={15} />
                  </a>
                ) : null}
                {!active ? (
                  <ConfirmDialogButton
                    action={deleteJobAction}
                    fields={{ jobId: job.id }}
                    title="Delete this video?"
                    message="This removes the job, its local video, thumbnail and log from VidPilot. This cannot be undone."
                    confirmLabel="Delete"
                    triggerClassName="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-black/[0.06] hover:text-danger"
                  >
                    <Trash2 size={15} />
                  </ConfirmDialogButton>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
