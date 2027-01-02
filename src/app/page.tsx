import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowUpRight,
  Clock3,
  Download,
  ImageDown,
  Sparkles,
  Trash2,
} from "lucide-react";
import AutoRefresh from "@/components/AutoRefresh";
import ConfirmDialogButton from "@/components/ConfirmDialogButton";
import Flash from "@/components/Flash";
import JobHistory from "@/components/JobHistory";
import StatusChip from "@/components/StatusChip";
import VideoThumb from "@/components/VideoThumb";
import VideoUploadForm from "@/components/VideoUploadForm";
import { deleteJobAction } from "@/app/actions";
import { isActiveJob, listAllJobs } from "@/lib/data";
import { flashFromSearch } from "@/lib/notices";
import { jobThumbnailUrl } from "@/lib/format";
import { formatDuration } from "@/lib/schedule";
import type { Job } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Auto montage" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function isReady(job: Job): boolean {
  return (job.status === "ready" || job.status === "published") && Boolean(job.mediaPath);
}

export default async function StudioPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const flash = flashFromSearch(params);
  const jobs = listAllJobs(120);
  const active = jobs
    .filter((job) => isActiveJob(job.status))
    .sort((a, b) => a.createdAt - b.createdAt);
  const ready = jobs.filter(isReady).sort((a, b) => b.createdAt - a.createdAt);

  return (
    <>
      <AutoRefresh enabled={active.length > 0} intervalMs={3000} />
      <Flash flash={flash} />

      <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="eyebrow">
            <span className="h-1.5 w-1.5 rounded-full bg-forest" aria-hidden="true" />
            Auto montage studio
          </p>
          <h1 className="display mt-3 max-w-3xl text-[clamp(2.6rem,4.8vw,4.2rem)]">
            Drop a recording. Get a ready video.
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-soft sm:text-[15px]">
            Upload one or several raw recordings. VidPilot edits them in the background into
            2–3 minute videos with a thumbnail: green-screen hook, music from the first
            second, on-screen text, effects and sound effects. Download the video and
            thumbnail, then upload to YouTube yourself.
          </p>
        </div>
        {active.length > 0 ? (
          <div className="flex items-center gap-2 rounded-full border border-line bg-surface px-4 py-2.5 text-xs font-medium text-ink-soft lg:shrink-0">
            <span className="h-1.5 w-1.5 rounded-full bg-forest pulse-soft" aria-hidden="true" />
            {active.length} editing now · updates live
          </div>
        ) : null}
      </header>

      <section className="card mt-7 p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="eyebrow">Upload recordings</p>
            <h2 className="display mt-1.5 text-[1.9rem]">Start a new montage</h2>
            <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-muted">
              Pick 2–3 files at once. A long source is split into as many 2:00–3:00 videos as
              possible, each with a random length. Green-screen intro becomes a hook over a
              blurred main screen. Nothing is uploaded to YouTube from here.
            </p>
          </div>
          <span className="hidden h-10 w-10 shrink-0 place-items-center rounded-full bg-lime-soft text-forest sm:grid">
            <Sparkles size={18} />
          </span>
        </div>
        <div className="mt-4">
          <VideoUploadForm />
        </div>
      </section>

      {active.length > 0 ? (
        <section className="mt-5">
          <div className="mb-3.5">
            <p className="eyebrow">In progress</p>
            <h2 className="display mt-1.5 text-[1.9rem]">Editing now</h2>
          </div>
          <div className="space-y-3">
            {active.map((job) => (
              <Link
                key={job.id}
                href={`/pipeline/${job.id}`}
                className="card group block p-4 transition-all hover:-translate-y-0.5 hover:border-forest/25 sm:p-5"
              >
                <div className="flex gap-4">
                  <div className="hidden w-[128px] shrink-0 sm:block">
                    <VideoThumb
                      title={job.title}
                      seed={job.id}
                      format={job.format}
                      imageUrl={jobThumbnailUrl(job)}
                      className="aspect-video w-full rounded-2xl"
                      compact
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-3">
                      <StatusChip status={job.status} />
                      <span className="text-xs font-semibold tabular-nums text-ink-soft">
                        {job.progress}%
                      </span>
                    </div>
                    <h3 className="mt-2 line-clamp-2 font-display text-[1.35rem] leading-[1.12] tracking-[-0.02em] sm:text-[1.5rem]">
                      {job.title}
                    </h3>
                    <p className="mt-1.5 text-xs text-ink-soft">{job.stageLabel}</p>
                    <div className="progress-track mt-4" aria-hidden="true">
                      <div
                        className="progress-bar shimmer"
                        style={{ width: `${Math.max(4, job.progress)}%` }}
                      />
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
                      <span>
                        {job.format === "short" ? "Shorts · 9:16" : "Long-form · 16:9"}
                        <span className="mx-1.5 opacity-40">·</span>
                        {formatDuration(job.durationSeconds)} target
                        {job.partCount > 1
                          ? ` · Part ${job.partIndex + 1} of ${job.partCount}`
                          : ""}
                      </span>
                      <span className="inline-flex items-center gap-1 font-semibold text-forest opacity-80 transition-opacity group-hover:opacity-100">
                        Watch progress
                        <ArrowUpRight size={12} />
                      </span>
                    </div>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {ready.length > 0 ? (
        <section className="card mt-5 p-5 sm:p-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="eyebrow">Ready to download</p>
              <h2 className="display mt-1.5 text-[1.9rem]">Finished videos</h2>
              <p className="mt-1.5 text-xs leading-relaxed text-muted">
                Each video is edited and saved with a thumbnail. Download both files, then
                upload the video to YouTube from your account.
              </p>
            </div>
            <span className="chip chip-green">{ready.length} ready</span>
          </div>
          <div className="mt-4 space-y-3">
            {ready.map((job) => (
              <div
                key={job.id}
                className="flex flex-col gap-3 rounded-[22px] border border-line bg-[#fbf9f4] p-3.5 lg:flex-row lg:items-center"
              >
                <Link href={`/pipeline/${job.id}`} className="w-full shrink-0 sm:w-[148px]">
                  <VideoThumb
                    title={job.title}
                    seed={job.id}
                    format={job.format}
                    imageUrl={jobThumbnailUrl(job)}
                    className="aspect-video w-full rounded-xl"
                    compact
                  />
                </Link>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusChip status="ready" />
                    <span className="inline-flex items-center gap-1 text-[11px] text-muted">
                      <Clock3 size={12} />
                      {formatDuration(job.durationSeconds)}
                      {job.partCount > 1
                        ? ` · Part ${job.partIndex + 1} of ${job.partCount}`
                        : ""}
                    </span>
                    <span className="text-[11px] text-muted">
                      · {job.format === "short" ? "Shorts 9:16" : "16:9"}
                    </span>
                  </div>
                  <Link
                    href={`/pipeline/${job.id}`}
                    className="mt-1.5 line-clamp-1 text-[14px] font-medium tracking-[-0.01em] hover:underline hover:underline-offset-4"
                  >
                    {job.title}
                  </Link>
                  {job.error ? (
                    <p className="mt-1 line-clamp-1 text-[11px] text-danger">{job.error}</p>
                  ) : null}
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <a
                    href={`/api/media/${job.id}/video.mp4?download=1`}
                    download
                    className="btn btn-primary"
                  >
                    <Download size={15} />
                    Download video
                  </a>
                  {job.thumbnailPath ? (
                    <a
                      href={`/api/media/${job.id}/thumbnail.jpg?download=1`}
                      download
                      className="btn btn-ghost"
                    >
                      <ImageDown size={15} />
                      Thumbnail
                    </a>
                  ) : null}
                  <Link href={`/pipeline/${job.id}`} className="btn btn-ghost">
                    Preview
                  </Link>
                  <ConfirmDialogButton
                    action={deleteJobAction}
                    fields={{ jobId: job.id }}
                    title="Delete this video?"
                    message="This removes the job, its local video, thumbnail and log from VidPilot. This cannot be undone."
                    confirmLabel="Delete"
                    triggerClassName="grid h-9 w-9 place-items-center rounded-full text-muted transition-colors hover:bg-black/[0.06] hover:text-danger"
                  >
                    <Trash2 size={15} />
                  </ConfirmDialogButton>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="card mt-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="eyebrow">Library</p>
            <h2 className="display mt-1.5 text-[1.9rem]">Every video</h2>
          </div>
          <p className="text-[11px] text-muted">
            {jobs.length} video{jobs.length === 1 ? "" : "s"} in this studio
          </p>
        </div>
        <div className="mt-4">
          <JobHistory jobs={jobs} />
        </div>
      </section>
    </>
  );
}
