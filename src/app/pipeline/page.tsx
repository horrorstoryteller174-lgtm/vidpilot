import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowUpRight,
  Bot,
  CalendarDays,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  Zap,
} from "lucide-react";
import AutoRefresh from "@/components/AutoRefresh";
import AutomationForm from "@/components/AutomationForm";
import Flash from "@/components/Flash";
import JobHistory from "@/components/JobHistory";
import StatusChip from "@/components/StatusChip";
import SubmitButton from "@/components/SubmitButton";
import VideoThumb from "@/components/VideoThumb";
import VideoUploadForm from "@/components/VideoUploadForm";
import { createVideoNowAction, deleteJobAction, publishJobAction, runDueJobsAction } from "@/app/actions";
import ConfirmDialogButton from "@/components/ConfirmDialogButton";
import {
  getActiveChannel,
  getAutomation,
  isActiveJob,
  listJobs,
} from "@/lib/data";
import { workerStatus } from "@/lib/worker";
import { flashFromSearch } from "@/lib/notices";
import { jobThumbnailUrl } from "@/lib/format";
import {
  formatDays,
  formatDuration,
  formatRunDateTime,
} from "@/lib/schedule";
import type { Job } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Pipeline" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function ActiveJobCard({ job }: { job: Job }) {
  return (
    <Link
      href={`/pipeline/${job.id}`}
      className="card group block p-4 transition-all hover:-translate-y-0.5 hover:border-forest/25 hover:shadow-[0_22px_44px_-30px_rgba(22,32,25,0.5)] sm:p-5"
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
              <span className="mx-1.5 opacity-40">·</span>
              {job.channelId ? (job.triggerSource === "schedule" ? "Scheduled" : job.triggerSource === "coach" ? "Coach experiment" : job.triggerSource === "upload" ? "Screen upload" : "Manual") : ""}
            </span>
            <span className="inline-flex items-center gap-1 font-semibold text-forest opacity-80 transition-opacity group-hover:opacity-100">
              Watch progress
              <ArrowUpRight size={12} />
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}

export default async function PipelinePage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const flash = flashFromSearch(params);
  const channel = getActiveChannel();
  if (!channel) redirect("/channels");

  const automation = getAutomation(channel.id);
  const jobs = listJobs(channel.id, 80);
  const active = jobs
    .filter((job) => isActiveJob(job.status))
    .sort((a, b) => a.createdAt - b.createdAt);
  const ready = jobs
    .filter((job) => job.status === "ready")
    .sort((a, b) => b.createdAt - a.createdAt);
  const worker = workerStatus();
  const tz = automation.timezone;

  return (
    <>
      <AutoRefresh enabled={active.length > 0} />
      <Flash flash={flash} />

      <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="eyebrow">
            <span className="h-1.5 w-1.5 rounded-full bg-forest" aria-hidden="true" />
            Studio · {channel.title}
          </p>
          <h1 className="display mt-3 max-w-3xl text-[clamp(2.6rem,4.4vw,3.9rem)]">
            From idea to upload, without the busywork.
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-soft sm:text-[15px]">
            Set the schedule once. VidPilot writes the angle, renders the scenes, assembles
            the video, fills in the SEO and uploads it while you are away. You can also
            upload your own screen recording and let it do the montage, SEO and upload.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
          <form action={runDueJobsAction}>
            <SubmitButton className="btn btn-ghost" pendingLabel="Checking…">
              <RefreshCw size={15} />
              Check schedule
            </SubmitButton>
          </form>
          <form action={createVideoNowAction}>
            <input type="hidden" name="channelId" value={channel.id} />
            <SubmitButton className="btn btn-primary" pendingLabel="Planning…">
              <Plus size={16} />
              Create video now
            </SubmitButton>
          </form>
        </div>
      </header>

      <div className="mt-7 grid gap-5 lg:grid-cols-[minmax(0,1fr)_390px] xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="min-w-0">
          <section className="card mb-5 p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow">Screen recording upload</p>
                <h2 className="display mt-1.5 text-[1.9rem]">Record it. VidPilot edits it.</h2>
                <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-muted">
                  Upload one or several raw recordings from your phone or computer at once.
                  VidPilot edits them in the background, one by one. It removes a
                  green-screen background for the hook, starts background music at once,
                  adds on-screen text, effects and sound effects on the loud moments, and
                  splits a long source into videos of 4:00–6:00 with random seconds.
                  Finished edits stay in Ready — nothing goes to YouTube until you press
                  upload.
                </p>
              </div>
              <span className="hidden h-10 w-10 shrink-0 place-items-center rounded-full bg-lime-soft text-forest sm:grid">
                <Sparkles size={18} />
              </span>
            </div>
            <div className="mt-4">
              <VideoUploadForm channelId={channel.id} />
            </div>
          </section>

          {ready.length > 0 ? (
            <section className="card mb-5 p-5 sm:p-6">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="eyebrow">Ready to upload</p>
                  <h2 className="display mt-1.5 text-[1.9rem]">Finished edits</h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted">
                    These videos are edited and saved. They wait here until you upload
                    them to YouTube.
                  </p>
                </div>
                <span className="chip chip-green">{ready.length} ready</span>
              </div>
              <div className="mt-4 space-y-3">
                {ready.map((job) => (
                  <div
                    key={job.id}
                    className="flex flex-col gap-3 rounded-[22px] border border-line bg-[#fbf9f4] p-3.5 sm:flex-row sm:items-center"
                  >
                    <Link href={`/pipeline/${job.id}`} className="w-full shrink-0 sm:w-[132px]">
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
                        <StatusChip status={job.status} />
                        <span className="text-[11px] text-muted">
                          {formatDuration(job.durationSeconds)}
                          {job.partCount > 1
                            ? ` · Part ${job.partIndex + 1} of ${job.partCount}`
                            : ""}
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
                    <div className="flex shrink-0 items-center gap-2">
                      <Link href={`/pipeline/${job.id}`} className="btn btn-ghost">
                        Preview
                      </Link>
                      <form action={publishJobAction}>
                        <input type="hidden" name="jobId" value={job.id} />
                        <SubmitButton className="btn btn-primary" pendingLabel="Starting…">
                          <Upload size={15} />
                          Upload to YouTube
                        </SubmitButton>
                      </form>
                      <ConfirmDialogButton
                        action={deleteJobAction}
                        fields={{ jobId: job.id }}
                        title="Delete this video?"
                        message={
                          job.youtubeVideoId
                            ? "This removes the job, its local files and log from VidPilot. The uploaded video stays live on YouTube."
                            : "This removes the job, its local files and log from VidPilot. This cannot be undone."
                        }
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

          <div className="mb-3 flex items-end justify-between gap-3">
            <div>
              <p className="eyebrow">Live queue</p>
              <h2 className="display mt-1.5 text-[1.9rem]">In the studio</h2>
            </div>
            {active.length > 0 ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-forest">
                <span className="h-1.5 w-1.5 rounded-full bg-forest pulse-soft" aria-hidden="true" />
                Updating live
              </span>
            ) : null}
          </div>

          {active.length > 0 ? (
            <div className="space-y-3">
              {active.map((job) => (
                <ActiveJobCard key={job.id} job={job} />
              ))}
            </div>
          ) : (
            <div className="card p-5 sm:p-6">
              <div className="flex flex-col gap-5">
                <div className="flex items-start gap-3.5">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-lime-soft text-forest">
                    <Sparkles size={19} />
                  </span>
                  <div>
                    <h3 className="font-display text-[1.5rem] leading-tight tracking-[-0.02em]">
                      The studio is free.
                    </h3>
                    <p className="mt-1.5 max-w-xl text-xs leading-relaxed text-muted">
                      Upload a recording above, create an AI video with a topic, or let the
                      worker pick up the next scheduled slot on its own.
                    </p>
                  </div>
                </div>
                <form
                  action={createVideoNowAction}
                  className="flex w-full flex-col gap-2 sm:flex-row"
                >
                  <input type="hidden" name="channelId" value={channel.id} />
                  <label className="sr-only" htmlFor="quick-topic">
                    Optional topic or title idea
                  </label>
                  <input
                    id="quick-topic"
                    name="topic"
                    className="input flex-1"
                    placeholder="Optional topic or title"
                    maxLength={100}
                  />
                  <SubmitButton className="btn btn-primary shrink-0" pendingLabel="Planning…">
                    <Zap size={15} />
                    Create video
                  </SubmitButton>
                </form>
              </div>
            </div>
          )}

          <section className="card mt-5 p-5 sm:p-6">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="eyebrow">Library</p>
                <h2 className="display mt-1.5 text-[1.9rem]">Every video</h2>
              </div>
              <p className="text-[11px] text-muted">
                {jobs.length} job{jobs.length === 1 ? "" : "s"} in this workspace
              </p>
            </div>
            <div className="mt-4">
              <JobHistory jobs={jobs} timezone={tz} />
            </div>
          </section>
        </div>

        <div className="min-w-0 space-y-4">
          <AutomationForm channelId={channel.id} automation={automation} />

          <section className="card p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="eyebrow">How it runs</p>
                <h2 className="display mt-1.5 text-[1.7rem]">No human in the loop.</h2>
              </div>
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-lime-soft text-forest">
                <Bot size={18} />
              </span>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-[#f8f6f0] px-3.5 py-3">
              <span
                className={`h-2 w-2 rounded-full ${
                  worker.started ? "bg-[#53a265] pulse-soft" : "bg-amber"
                }`}
                aria-hidden="true"
              />
              <span className="text-xs font-semibold text-ink">
                {worker.started ? "Worker running" : "Worker not detected"}
              </span>
              <span className="text-[11px] text-muted">
                {worker.started
                  ? `· ${worker.running} rendering now · checks queue every 4s`
                  : "· start the app with npm run dev or npm start"}
              </span>
            </div>

            <ol className="mt-5 space-y-4">
              {[
                {
                  icon: Wand2,
                  title: "Plan",
                  copy: "Picks a fresh angle, writes the scenes, title, description, chapters and tags.",
                },
                {
                  icon: Sparkles,
                  title: "Render",
                  copy: "Magi 2 renders each scene from a detailed visual prompt, with sound.",
                },
                {
                  icon: CalendarDays,
                  title: "Upload",
                  copy: "Joins the scenes, grabs a thumbnail, uploads through YouTube's resumable API and sets the AI disclosure.",
                },
                {
                  icon: Bot,
                  title: "Learn",
                  copy: "Reads YouTube Analytics, scores the result and turns it into new coach actions.",
                },
              ].map((step, index) => {
                const Icon = step.icon;
                return (
                  <li key={step.title} className="flex gap-3.5">
                    <span className="relative grid h-8 w-8 shrink-0 place-items-center rounded-full border border-line bg-[#fbf9f4] text-forest">
                      <Icon size={14} />
                      <span className="absolute -left-0.5 -top-0.5 grid h-4 w-4 place-items-center rounded-full bg-ink text-[8px] font-bold text-white">
                        {index + 1}
                      </span>
                    </span>
                    <div>
                      <p className="text-[13px] font-semibold">{step.title}</p>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted">{step.copy}</p>
                    </div>
                  </li>
                );
              })}
            </ol>

            <div className="mt-5 grid grid-cols-2 gap-2 border-t border-line pt-4 text-[11px]">
              <div className="rounded-xl bg-[#f8f6f0] px-3 py-2.5">
                <p className="font-medium uppercase tracking-[0.1em] text-muted">Next slot</p>
                <p className="mt-1 font-medium text-ink">
                  {automation.nextRunAt
                    ? formatRunDateTime(automation.nextRunAt, tz)
                    : "Paused"}
                </p>
              </div>
              <div className="rounded-xl bg-[#f8f6f0] px-3 py-2.5">
                <p className="font-medium uppercase tracking-[0.1em] text-muted">Rhythm</p>
                <p className="mt-1 font-medium text-ink">
                  {automation.publishDays.length > 0
                    ? `${formatDays(automation.publishDays)} · ${automation.publishTimes.join(", ")}`
                    : "Not set"}
                </p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
