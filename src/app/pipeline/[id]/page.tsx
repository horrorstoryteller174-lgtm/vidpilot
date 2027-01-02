import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Clock3,
  Download,
  ImageDown,
  ListVideo,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import AutoRefresh from "@/components/AutoRefresh";
import ConfirmDialogButton from "@/components/ConfirmDialogButton";
import Flash from "@/components/Flash";
import JobMetadataForm from "@/components/JobMetadataForm";
import StatusChip from "@/components/StatusChip";
import SubmitButton from "@/components/SubmitButton";
import VideoThumb from "@/components/VideoThumb";
import { deleteJobAction, retryJobAction } from "@/app/actions";
import { getJob, getJobEvents, isActiveJob } from "@/lib/data";
import { flashFromSearch } from "@/lib/notices";
import {
  formatSeconds,
  jobThumbnailUrl,
  jobVideoUrl,
  scoreMeta,
} from "@/lib/format";
import { formatDateTimeLocal, relativeTime } from "@/lib/schedule";
import type { FlashMessage } from "@/lib/types";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const job = getJob(id);
  return { title: job?.title ?? "Video" };
}

const STEPS = [
  { label: "Auto-edit", desc: "Hook, music, text, effects" },
  { label: "Thumbnail & text", desc: "Thumbnail, title, tags" },
  { label: "Ready", desc: "Download video and thumbnail" },
];

export default async function JobPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: SearchParams;
}) {
  const { id } = await params;
  const query = await searchParams;
  const job = getJob(id);
  if (!job) notFound();

  const events = getJobEvents(job.id);
  const tz = "UTC";
  const active = isActiveJob(job.status);
  const ready = (job.status === "ready" || job.status === "published") && Boolean(job.mediaPath);
  const videoUrl = jobVideoUrl(job);
  const thumbnailUrl = jobThumbnailUrl(job);
  const score = job.metadata.seo.score;
  const checks = job.metadata.seo.checks ?? [];
  const keyword = job.metadata.seo.keyword || job.topic || "focus topic";
  const scoreLabel = scoreMeta(score);

  const notices: Record<string, FlashMessage> = {
    retry: {
      type: "success",
      message: "Job queued for another edit. Progress will appear here.",
    },
  };
  const flash = flashFromSearch(query, { notices });

  const stepState = (index: number): "done" | "active" | "error" | "pending" => {
    if (job.status === "ready" || job.status === "published") return "done";
    if (job.status === "failed") {
      const failedAt = job.progress >= 70 ? 2 : job.progress >= 25 ? 1 : 0;
      if (index < failedAt) return "done";
      return index === failedAt ? "error" : "pending";
    }
    if (active) {
      const activeAt =
        job.status === "queued" ? 0 : job.progress >= 72 ? 2 : job.progress >= 30 ? 1 : 0;
      if (index < activeAt) return "done";
      return index === activeAt ? "active" : "pending";
    }
    return "pending";
  };

  const downloadBase = `/api/media/${job.id}`;

  return (
    <>
      <AutoRefresh enabled={active} intervalMs={3000} />
      <Flash flash={flash} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-soft transition-colors hover:text-ink"
        >
          <ArrowLeft size={15} />
          Back to studio
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <StatusChip status={job.status} />
          <span className="chip chip-gray">
            {job.format === "short" ? "Shorts · 9:16" : "Long-form · 16:9"}
          </span>
        </div>
      </div>

      <header className="mt-5 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <p className="eyebrow">
            Studio
            <span className="opacity-40">/</span>
            <span className="font-mono text-[10px] normal-case tracking-normal">{job.id}</span>
          </p>
          <h1 className="display mt-2.5 max-w-4xl text-[clamp(2.2rem,4.3vw,3.8rem)]">
            {job.title}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-ink-soft">
            {job.status === "failed"
              ? `Stopped after ${job.attempts} attempt${job.attempts === 1 ? "" : "s"} · ${relativeTime(job.updatedAt)}`
              : ready
                ? `Ready since ${relativeTime(job.updatedAt)} · download the video and thumbnail`
                : `${job.stageLabel} · started ${relativeTime(job.createdAt)}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {ready ? (
            <>
              <a
                href={`${downloadBase}/video.mp4?download=1`}
                download
                className="btn btn-primary"
              >
                <Download size={15} />
                Download video
              </a>
              {job.thumbnailPath ? (
                <a
                  href={`${downloadBase}/thumbnail.jpg?download=1`}
                  download
                  className="btn btn-ghost"
                >
                  <ImageDown size={15} />
                  Thumbnail
                </a>
              ) : null}
            </>
          ) : null}
          {job.status === "failed" ? (
            <form action={retryJobAction}>
              <input type="hidden" name="jobId" value={job.id} />
              <SubmitButton className="btn btn-primary" pendingLabel="Requeueing…">
                <RotateCcw size={15} />
                Retry edit
              </SubmitButton>
            </form>
          ) : null}
          {!active ? (
            <ConfirmDialogButton
              action={deleteJobAction}
              fields={{ jobId: job.id }}
              title="Delete this job?"
              message="This removes the job, its local video, thumbnail and log from VidPilot. This cannot be undone."
              confirmLabel="Delete job"
            >
              <Trash2 size={14} />
              Delete
            </ConfirmDialogButton>
          ) : null}
        </div>
      </header>

      <div className="mt-7 grid gap-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] xl:grid-cols-[minmax(0,1.25fr)_420px]">
        <div className="min-w-0 space-y-5">
          <section className="card overflow-hidden">
            {videoUrl ? (
              <div
                className={`bg-[#0a140f] p-3 sm:p-4 ${
                  job.format === "short" ? "flex justify-center" : ""
                }`}
              >
                <div
                  className={`overflow-hidden rounded-[20px] bg-black ${
                    job.format === "short" ? "w-full max-w-[320px]" : "w-full"
                  }`}
                >
                  <video
                    key={videoUrl}
                    controls
                    playsInline
                    preload="metadata"
                    poster={thumbnailUrl ?? undefined}
                    className={`w-full bg-black ${
                      job.format === "short"
                        ? "aspect-[9/16] max-h-[620px] object-contain"
                        : "aspect-video"
                    }`}
                    src={videoUrl}
                  />
                </div>
              </div>
            ) : active ? (
              <div className="relative flex min-h-[320px] items-center justify-center overflow-hidden bg-forest-deep p-6 text-center sm:min-h-[400px]">
                <div
                  className="pointer-events-none absolute -right-16 -top-20 h-72 w-72 rounded-full border-[28px] border-lime/10"
                  aria-hidden="true"
                />
                <div
                  className="pointer-events-none absolute -bottom-24 -left-10 h-64 w-64 rounded-full bg-lime/[0.06] blur-2xl"
                  aria-hidden="true"
                />
                <div className="relative z-10 w-full max-w-md">
                  <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-lime/15 text-lime">
                    <Sparkles size={24} className="pulse-soft" />
                  </span>
                  <p className="mt-5 text-[10px] font-semibold uppercase tracking-[0.18em] text-lime">
                    {job.status === "queued" ? "Waiting for the worker" : job.stageLabel}
                  </p>
                  <h2 className="display mt-2 text-[2.1rem] leading-[1.02] text-white">
                    {job.status === "queued" ? "Your recording is next in line." : "Auto-montage is running."}
                  </h2>
                  <p className="mx-auto mt-3 max-w-sm text-xs leading-relaxed text-white/50">
                    VidPilot removes the green background for the hook, adds music, on-screen
                    text, effects and sound effects, then keeps the finished video and
                    thumbnail in Ready for download.
                  </p>
                  <div className="mx-auto mt-6 max-w-xs">
                    <div className="h-2 overflow-hidden rounded-full bg-white/10">
                      <div
                        className="progress-bar shimmer h-full"
                        style={{ width: `${Math.max(6, job.progress)}%` }}
                      />
                    </div>
                    <p className="mt-2 text-[11px] font-medium tabular-nums text-white/55">
                      {job.progress}% · updates automatically
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex min-h-[300px] items-center justify-center bg-[#f0ece3] p-5 sm:min-h-[380px] sm:p-8">
                <div className="w-full max-w-2xl">
                  <VideoThumb
                    title={job.title}
                    seed={job.id}
                    format={job.format}
                    imageUrl={thumbnailUrl}
                    className={`${
                      job.format === "short"
                        ? "mx-auto aspect-[9/16] w-full max-w-[250px]"
                        : "aspect-video w-full"
                    } rounded-[22px] shadow-[0_24px_48px_-30px_rgba(15,35,27,0.65)]`}
                    label="VidPilot edit"
                  />
                </div>
              </div>
            )}

            <div className="p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-ink-soft">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      ready
                        ? "bg-[#53a265]"
                        : job.status === "failed"
                          ? "bg-danger"
                          : "bg-amber pulse-soft"
                    }`}
                    aria-hidden="true"
                  />
                  <span className="font-semibold text-ink">{job.stageLabel}</span>
                  {active ? <span className="text-muted">· {job.progress}%</span> : null}
                </div>
                {job.durationSeconds > 0 ? (
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-muted">
                    <Clock3 size={13} />
                    {formatSeconds(job.durationSeconds)}
                  </span>
                ) : null}
              </div>

              <ol className="mt-5 grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-3">
                {STEPS.map((step, index) => {
                  const state = stepState(index);
                  return (
                    <li key={step.label}>
                      <div
                        className={`h-1.5 rounded-full ${
                          state === "done"
                            ? "bg-forest"
                            : state === "active"
                              ? "bg-lime"
                              : state === "error"
                                ? "bg-danger"
                                : "bg-line"
                        } ${state === "active" ? "pulse-soft" : ""}`}
                        aria-hidden="true"
                      />
                      <div className="mt-2 flex items-center gap-1.5">
                        <span
                          className={`text-[11px] font-semibold ${
                            state === "pending" ? "text-muted" : "text-ink"
                          }`}
                        >
                          {step.label}
                        </span>
                        {state === "done" ? <Check size={12} className="text-forest" /> : null}
                        {state === "error" ? <X size={12} className="text-danger" /> : null}
                      </div>
                      <p className="mt-0.5 text-[10px] leading-snug text-muted">{step.desc}</p>
                    </li>
                  );
                })}
              </ol>

              {ready ? (
                <div className="mt-5 flex flex-wrap items-center gap-2 rounded-2xl border border-[#cfe7b3] bg-[#eef8e2] px-4 py-3.5 text-[13px] leading-relaxed text-[#245432]">
                  <p className="min-w-[200px] flex-1">
                    The video and thumbnail are ready. Download both files, then upload the
                    video to YouTube from your account.
                  </p>
                  <a
                    href={`${downloadBase}/video.mp4?download=1`}
                    download
                    className="btn btn-primary btn-sm"
                  >
                    <Download size={14} />
                    Video
                  </a>
                  {job.thumbnailPath ? (
                    <a
                      href={`${downloadBase}/thumbnail.jpg?download=1`}
                      download
                      className="btn btn-ghost btn-sm"
                    >
                      <ImageDown size={14} />
                      Thumbnail
                    </a>
                  ) : null}
                </div>
              ) : null}

              {job.error && (job.status === "failed" || job.status === "ready") ? (
                <div className="mt-5 flex items-start gap-2.5 rounded-2xl border border-[#f2c5bb] bg-danger-soft px-4 py-3.5 text-[13px] leading-relaxed text-[#8d3827]">
                  <AlertTriangle size={17} className="mt-0.5 shrink-0" />
                  <div>
                    <p className="font-semibold">This edit needs attention</p>
                    <p className="mt-0.5 break-words">{job.error}</p>
                    <p className="mt-1.5 text-xs opacity-80">
                      Fix the cause, then use Retry edit. The recording and upload text are kept.
                    </p>
                  </div>
                </div>
              ) : null}
            </div>
          </section>

          <section className="card p-5 sm:p-6">
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="eyebrow">Activity log</p>
                <h2 className="display mt-1.5 text-[1.85rem]">Every step, recorded</h2>
              </div>
              <span className="chip chip-gray">{events.length} events</span>
            </div>

            {events.length > 0 ? (
              <ol className="mt-5">
                {events.map((event, index) => (
                  <li key={event.id} className="relative flex gap-3.5 pb-5 last:pb-0">
                    {index < events.length - 1 ? (
                      <span
                        className="absolute left-[5px] top-3.5 h-[calc(100%-4px)] w-px bg-line"
                        aria-hidden="true"
                      />
                    ) : null}
                    <span
                      className={`relative z-10 mt-1.5 h-[11px] w-[11px] shrink-0 rounded-full border-2 border-surface ${
                        event.level === "success"
                          ? "bg-[#53a265]"
                          : event.level === "error"
                            ? "bg-danger"
                            : event.level === "warning"
                              ? "bg-amber"
                              : "bg-[#93a39a]"
                      }`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="chip chip-gray capitalize">{event.stage}</span>
                        <span className="text-[11px] text-muted">
                          {formatDateTimeLocal(event.createdAt, tz)} · {relativeTime(event.createdAt)}
                        </span>
                      </div>
                      <p
                        className={`mt-1.5 break-words text-[13px] leading-relaxed ${
                          event.level === "error" ? "text-danger" : "text-ink-soft"
                        }`}
                      >
                        {event.message}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-4 text-sm text-muted">No events recorded yet.</p>
            )}
          </section>
        </div>

        <div className="min-w-0 space-y-5">
          <section className="card p-5 sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="eyebrow">For your YouTube upload</p>
                <h2 className="display mt-1.5 text-[1.85rem]">Title, text &amp; tags</h2>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <div className="text-right">
                  <p className="display text-[2.3rem] leading-none tabular-nums">{score}</p>
                  <p className="mt-1 text-[9px] font-semibold uppercase tracking-[0.13em] text-muted">
                    SEO score
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span
                className={`chip ${
                  score >= 85 ? "chip-green" : score >= 65 ? "chip-amber" : "chip-red"
                }`}
              >
                {scoreLabel.label}
              </span>
              <span className="chip chip-gray max-w-full truncate">Focus: {keyword}</span>
            </div>

            <JobMetadataForm job={job} />

            {checks.length > 0 ? (
              <div className="mt-6 border-t border-line pt-5">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.13em] text-muted">
                    On-page checks
                  </h3>
                  <span className="text-[11px] text-muted">
                    {checks.filter((check) => check.pass).length}/{checks.length} passing
                  </span>
                </div>
                <ul className="mt-3.5 space-y-2.5">
                  {checks.map((check) => (
                    <li key={check.label} className="flex items-start gap-2.5 text-xs leading-relaxed">
                      <span
                        className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full ${
                          check.pass
                            ? "bg-[#e5f4d9] text-[#2f7a3e]"
                            : "bg-danger-soft text-danger"
                        }`}
                        aria-hidden="true"
                      >
                        {check.pass ? (
                          <Check size={10} strokeWidth={3} />
                        ) : (
                          <X size={10} strokeWidth={3} />
                        )}
                      </span>
                      <span className={check.pass ? "text-ink-soft" : "text-[#8d3827]"}>
                        {check.label}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {job.metadata.alternateTitles.length > 0 ? (
              <div className="mt-5 border-t border-line pt-5">
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.13em] text-muted">
                  Alternate titles to test
                </h3>
                <ul className="mt-3 space-y-2">
                  {job.metadata.alternateTitles.map((title) => (
                    <li
                      key={title}
                      className="rounded-xl bg-[#f8f6f0] px-3.5 py-2.5 text-xs leading-relaxed text-ink-soft"
                    >
                      {title}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {job.metadata.hashtags.length > 0 ? (
              <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line pt-5">
                <span className="text-[11px] font-semibold uppercase tracking-[0.13em] text-muted">
                  Hashtags
                </span>
                {job.metadata.hashtags.map((tag) => (
                  <span key={tag} className="chip chip-gray">
                    {tag}
                  </span>
                ))}
              </div>
            ) : null}
          </section>

          <section className="card p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Job details</p>
                <h2 className="display mt-1.5 text-[1.75rem]">The fine print</h2>
              </div>
              <ListVideo size={18} className="mt-1 shrink-0 text-muted" />
            </div>
            <dl className="mt-5">
              {[
                {
                  label: "Format",
                  value: `${job.format === "short" ? "Shorts · 9:16" : "Long-form · 16:9"} · ${formatSeconds(job.durationSeconds)}`,
                },
                {
                  label: "Split",
                  value:
                    job.partCount > 1
                      ? `Part ${job.partIndex + 1} of ${job.partCount} · source ${formatSeconds(Math.round(job.partStart))}–${formatSeconds(Math.round(job.partEnd))}`
                      : "Single video",
                },
                { label: "Created", value: formatDateTimeLocal(job.createdAt, tz) },
                { label: "Montage engine", value: job.provider },
                { label: "Attempts", value: String(job.attempts) },
              ].map((row) => (
                <div
                  key={row.label}
                  className="flex items-start justify-between gap-4 border-b border-line py-3 text-xs last:border-b-0"
                >
                  <dt className="shrink-0 text-muted">{row.label}</dt>
                  <dd className="min-w-0 break-words text-right font-medium text-ink">
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </div>
    </>
  );
}
