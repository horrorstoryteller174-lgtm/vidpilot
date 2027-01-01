import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Check,
  Clock3,
  ExternalLink,
  ListVideo,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import AutoRefresh from "@/components/AutoRefresh";
import ConfirmDialogButton from "@/components/ConfirmDialogButton";
import Flash from "@/components/Flash";
import JobMetadataForm from "@/components/JobMetadataForm";
import SmartLink from "@/components/SmartLink";
import StatusChip from "@/components/StatusChip";
import SubmitButton from "@/components/SubmitButton";
import VideoThumb from "@/components/VideoThumb";
import { deleteJobAction, publishJobAction, retryJobAction } from "@/app/actions";
import {
  getAutomation,
  getChannel,
  getJob,
  getJobEvents,
  isActiveJob,
} from "@/lib/data";
import { flashFromSearch } from "@/lib/notices";
import {
  formatSeconds,
  jobThumbnailUrl,
  jobVideoUrl,
  scoreMeta,
} from "@/lib/format";
import {
  formatDateTimeLocal,
  formatRunDateTime,
  relativeTime,
} from "@/lib/schedule";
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

const AI_STEPS = [
  { label: "Idea & SEO", desc: "Topic, script, title, tags" },
  { label: "Render", desc: "Scenes generated and joined" },
  { label: "Upload", desc: "YouTube upload + thumbnail" },
  { label: "Live", desc: "Available on the channel" },
];

const UPLOAD_STEPS = [
  { label: "Auto-edit", desc: "Hook, music, text, effects" },
  { label: "SEO & preview", desc: "Title, tags, chapters, thumbnail" },
  { label: "Ready", desc: "Saved until you press upload" },
  { label: "Uploaded", desc: "YouTube upload + thumbnail" },
];

function triggerLabel(trigger: string): string {
  const labels: Record<string, string> = {
    schedule: "Autopilot schedule",
    manual: "Manual request",
    coach: "Coach experiment",
    system: "System",
    upload: "Screen upload",
  };
  return labels[trigger] ?? trigger;
}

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
  const channel = getChannel(job.channelId);
  if (!channel) notFound();

  const automation = getAutomation(channel.id);
  const events = getJobEvents(job.id);
  const tz = automation.timezone;
  const active = isActiveJob(job.status);
  const videoUrl = jobVideoUrl(job);
  const thumbnailUrl = jobThumbnailUrl(job);
  const score = job.metadata.seo.score;
  const checks = job.metadata.seo.checks ?? [];
  const keyword = job.metadata.seo.keyword || job.topic || "focus topic";
  const scoreLabel = scoreMeta(score);
  const totalScenes = job.scenes.reduce((sum, scene) => sum + scene.duration, 0);
  const steps = job.source === "upload" ? UPLOAD_STEPS : AI_STEPS;

  const notices: Record<string, FlashMessage> = {
    created: {
      type: "success",
      message:
        "Video created. The worker starts within a few seconds and this page updates itself.",
    },
    coach: {
      type: "success",
      message: "Coach experiment added. The worker starts it within a few seconds.",
    },
    retry: {
      type: "success",
      message: "Job queued for another attempt. Progress will appear here.",
    },
  };
  const flash = flashFromSearch(query, { notices });

  const reached =
    job.status === "published"
      ? steps.length - 1
      : job.status === "failed"
        ? job.progress >= 75
          ? 2
          : job.progress >= 15
            ? 1
            : 0
        : job.status === "ready" || job.status === "uploading"
          ? 3
          : job.status === "generating" || job.status === "scripting"
            ? job.source === "upload"
              ? 0
              : 1
            : 0;

  const stepState = (index: number): "done" | "active" | "error" | "pending" => {
    if (job.status === "published") return "done";
    if (index < reached) return "done";
    if (index === reached) return job.status === "failed" ? "error" : "active";
    return "pending";
  };

  const detailRows: { label: string; value: string; href?: string }[] = [
    { label: "Channel", value: channel.title },
    {
      label: "Format",
      value:
        job.source === "upload"
          ? `${job.format === "short" ? "Shorts · 9:16" : "Long-form · 16:9"} · ${formatSeconds(job.durationSeconds)}`
          : job.format === "short"
            ? `Shorts · 9:16 · ${job.scenes.length} scenes`
            : `Long-form · 16:9 · ${job.scenes.length} scenes`,
    },
    {
      label: "Privacy",
      value: job.privacyStatus.charAt(0).toUpperCase() + job.privacyStatus.slice(1),
    },
    { label: "Scheduled slot", value: formatRunDateTime(job.scheduledFor, tz) },
    { label: "Created", value: formatRunDateTime(job.createdAt, tz) },
    {
      label: "Published",
      value: job.publishedAt ? formatRunDateTime(job.publishedAt, tz) : "Not yet",
    },
    {
      label: job.source === "upload" ? "Montage engine" : "Render engine",
      value: job.provider,
    },
    { label: "Triggered by", value: triggerLabel(job.triggerSource) },
    { label: "Attempts", value: String(job.attempts) },
    ...(job.youtubeVideoId
      ? [{ label: "YouTube ID", value: job.youtubeVideoId }]
      : []),
    {
      label: "AI disclosure",
      value:
        job.source === "upload"
          ? "Not flagged — real recorded footage"
          : "Altered or synthetic content flagged on upload",
    },
    ...(job.source === "upload" && job.partCount > 1
      ? [
          {
            label: "Split",
            value: `Part ${job.partIndex + 1} of ${job.partCount} · source ${formatSeconds(Math.round(job.partStart))}–${formatSeconds(Math.round(job.partEnd))}`,
          },
        ]
      : []),
  ];

  return (
    <>
      <AutoRefresh enabled={active} intervalMs={3000} />
      <Flash flash={flash} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/pipeline"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-soft transition-colors hover:text-ink"
        >
          <ArrowLeft size={15} />
          Back to pipeline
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
            {channel.title}
            <span className="opacity-40">/</span>
            <span className="font-mono text-[10px] normal-case tracking-normal">{job.id}</span>
          </p>
          <h1 className="display mt-2.5 max-w-4xl text-[clamp(2.2rem,4.3vw,3.8rem)]">
            {job.title}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-ink-soft">
            {job.status === "published"
              ? `${job.privacyStatus === "public" ? "Published" : `Uploaded as ${job.privacyStatus}`} ${relativeTime(job.publishedAt ?? job.updatedAt)} · ${formatRunDateTime(job.publishedAt ?? job.updatedAt, tz)}`
              : job.status === "failed"
                ? `Stopped after ${job.attempts} attempt${job.attempts === 1 ? "" : "s"} · ${relativeTime(job.updatedAt)}`
                : job.status === "ready"
                  ? `Ready since ${relativeTime(job.updatedAt)} · not uploaded to YouTube yet`
                  : `${job.stageLabel} · created ${relativeTime(job.createdAt)}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {job.status === "ready" ? (
            <form action={publishJobAction}>
              <input type="hidden" name="jobId" value={job.id} />
              <SubmitButton className="btn btn-primary" pendingLabel="Starting…">
                <Upload size={15} />
                Upload to YouTube
              </SubmitButton>
            </form>
          ) : null}
          {job.status === "failed" ? (
            <form action={retryJobAction}>
              <input type="hidden" name="jobId" value={job.id} />
              <SubmitButton className="btn btn-primary" pendingLabel="Requeueing…">
                <RotateCcw size={15} />
                {job.source === "upload" ? "Retry edit" : "Retry render"}
              </SubmitButton>
            </form>
          ) : null}
          {job.youtubeUrl ? (
            <a
              href={job.youtubeUrl}
              target="_blank"
              rel="noreferrer"
              className="btn btn-primary"
            >
              View on YouTube
              <ExternalLink size={15} />
            </a>
          ) : null}
          {!active ? (
            <ConfirmDialogButton
              action={deleteJobAction}
              fields={{ jobId: job.id }}
              title="Delete this job?"
              message={
                job.youtubeVideoId
                  ? "This removes the job, its local render files and its log from VidPilot. The uploaded video stays live on YouTube."
                  : "This removes the job, its local render files and its log from VidPilot. This cannot be undone."
              }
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
                    {job.status === "queued"
                      ? job.source === "upload"
                        ? "Your recording is next in line."
                        : "Your video is next in line."
                      : job.source === "upload"
                        ? job.status === "uploading"
                          ? "Uploading to YouTube."
                          : "Auto-montage is running."
                        : job.format === "short"
                          ? "Vertical scenes are taking shape."
                          : "Scenes are taking shape."}
                  </h2>
                  <p className="mx-auto mt-3 max-w-sm text-xs leading-relaxed text-white/50">
                    {job.source === "upload"
                      ? "VidPilot removes the green background for the hook, adds music, on-screen text, effects and sound effects, then keeps the finished video in Ready."
                      : job.provider === "magi-2"
                        ? "Magi 2 renders each scene separately. This can take a few minutes per scene."
                        : "The autopilot worker is building this video. Feel free to leave and come back."}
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
                    className={`${
                      job.format === "short"
                        ? "mx-auto aspect-[9/16] w-full max-w-[250px]"
                        : "aspect-video w-full"
                    } rounded-[22px] shadow-[0_24px_48px_-30px_rgba(15,35,27,0.65)]`}
                    label="VidPilot original"
                  />
                </div>
              </div>
            )}

            <div className="p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-ink-soft">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      job.status === "published" || job.status === "ready"
                        ? "bg-[#53a265]"
                        : job.status === "failed"
                          ? "bg-danger"
                          : "bg-amber pulse-soft"
                    }`}
                    aria-hidden="true"
                  />
                  <span className="font-semibold text-ink">{job.stageLabel}</span>
                  {active ? (
                    <span className="text-muted">
                      · {job.progress}% · edits unlock when the render ends
                    </span>
                  ) : null}
                </div>
                {job.durationSeconds > 0 ? (
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-muted">
                    <Clock3 size={13} />
                    {formatSeconds(job.durationSeconds)}
                  </span>
                ) : null}
              </div>

              <ol className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4">
                {steps.map((step, index) => {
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

              {job.error && (job.status === "failed" || job.status === "ready") ? (
                <div className="mt-5 flex items-start gap-2.5 rounded-2xl border border-[#f2c5bb] bg-danger-soft px-4 py-3.5 text-[13px] leading-relaxed text-[#8d3827]">
                  <AlertTriangle size={17} className="mt-0.5 shrink-0" />
                  <div>
                    <p className="font-semibold">
                      {job.status === "ready" ? "Upload needs attention" : "This render needs attention"}
                    </p>
                    <p className="mt-0.5 break-words">{job.error}</p>
                    <p className="mt-1.5 text-xs opacity-80">
                      {job.status === "ready"
                        ? "The edited video is kept. Press Upload to YouTube to try again, or check the channel connection in Channels."
                        : job.source === "upload"
                          ? "Fix the cause, then use Retry edit. The recording and SEO package are kept."
                          : "Fix the cause, then use Retry render. The storyboard and SEO package are kept."}
                    </p>
                  </div>
                </div>
              ) : null}

            </div>
          </section>

          {job.source !== "upload" ? (
          <section className="card p-5 sm:p-6">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="eyebrow">Storyboard &amp; script</p>
                <h2 className="display mt-1.5 text-[1.85rem]">How the video unfolds</h2>
              </div>
              <span className="chip chip-gray">
                {job.scenes.length} scene{job.scenes.length === 1 ? "" : "s"} ·{" "}
                {formatSeconds(totalScenes)}
              </span>
            </div>

            {job.scenes.length > 0 ? (
              <ol className="mt-5 space-y-3">
                {job.scenes.map((scene, index) => (
                  <li
                    key={`${job.id}-${scene.id}`}
                    className="rounded-[22px] border border-line bg-[#fbf9f4] p-4 sm:p-5"
                  >
                    <div className="flex gap-4">
                      <div className="hidden w-[92px] shrink-0 sm:block">
                        <VideoThumb
                          title={scene.title}
                          seed={`${job.id}-${scene.id}`}
                          format={job.format}
                          className="aspect-video w-full rounded-xl"
                          compact
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-3">
                          <span className="inline-flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                            <span className="grid h-5 w-5 place-items-center rounded-full bg-ink text-[9px] font-bold text-white">
                              {index + 1}
                            </span>
                            Scene {index + 1}
                          </span>
                          <span className="chip chip-gray">{formatSeconds(scene.duration)}</span>
                        </div>
                        <h3 className="mt-2 font-display text-[1.32rem] leading-tight tracking-[-0.02em]">
                          {scene.title}
                        </h3>
                        <p className="mt-2 text-[13px] leading-relaxed text-ink-soft">
                          {scene.narration}
                        </p>
                        <div className="mt-3 rounded-2xl border border-line bg-white/70 px-3.5 py-3">
                          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
                            <Wand2 size={12} />
                            Visual prompt
                          </p>
                          <p className="mt-1.5 text-[12px] leading-relaxed text-muted">
                            {scene.visualPrompt}
                          </p>
                        </div>
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-4 text-sm text-muted">No storyboard scenes were saved for this job.</p>
            )}
          </section>
          ) : null}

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
                <p className="eyebrow">Search optimization</p>
                <h2 className="display mt-1.5 text-[1.85rem]">SEO package</h2>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <div className="text-right">
                  <p className="display text-[2.3rem] leading-none tabular-nums">{score}</p>
                  <p className="mt-1 text-[9px] font-semibold uppercase tracking-[0.13em] text-muted">
                    SEO score
                  </p>
                </div>
                <span
                  className={`grid h-12 w-12 place-items-center rounded-full text-[11px] font-bold ${
                    score >= 85
                      ? "bg-[#e8f6d9] text-[#235d36]"
                      : score >= 65
                        ? "bg-amber-soft text-[#815a16]"
                        : "bg-danger-soft text-danger"
                  }`}
                >
                  {score >= 85 ? <ShieldCheck size={21} /> : <Search size={19} />}
                </span>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span
                className={`chip ${
                  score >= 85
                    ? "chip-green"
                    : score >= 65
                      ? "chip-amber"
                      : "chip-red"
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
              {detailRows.map((row) => (
                <div
                  key={row.label}
                  className="flex items-start justify-between gap-4 border-b border-line py-3 text-xs last:border-b-0"
                >
                  <dt className="shrink-0 text-muted">{row.label}</dt>
                  <dd className="min-w-0 break-words text-right font-medium text-ink">
                    {row.label === "YouTube ID" && job.youtubeUrl ? (
                      <a
                        href={job.youtubeUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-[11px] text-forest underline underline-offset-2"
                      >
                        {row.value}
                        <ExternalLink size={11} />
                      </a>
                    ) : (
                      row.value
                    )}
                  </dd>
                </div>
              ))}
            </dl>

            {job.youtubeUrl ? (
              <SmartLink
                href={job.youtubeUrl}
                external
                className="btn btn-ghost mt-5 w-full"
              >
                Open video on YouTube
                <ArrowUpRight size={15} />
              </SmartLink>
            ) : null}
          </section>
        </div>
      </div>
    </>
  );
}
