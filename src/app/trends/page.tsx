import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowUpRight,
  CircleAlert,
  Clock3,
  Eye,
  Flame,
  RefreshCw,
  Sparkles,
  ThumbsUp,
  TrendingUp,
} from "lucide-react";
import Flash from "@/components/Flash";
import SubmitButton from "@/components/SubmitButton";
import VideoThumb from "@/components/VideoThumb";
import { refreshTrendsAction } from "@/app/actions";
import { getActiveChannel, getAutomation } from "@/lib/data";
import { getNicheTrends } from "@/lib/trends";
import type { TrendVideo } from "@/lib/trends";
import { flashFromSearch } from "@/lib/notices";
import { formatCompact, formatSeconds } from "@/lib/format";
import { relativeTime } from "@/lib/schedule";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Trends" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function agoLabel(value: string | null): string {
  if (!value) return "";
  const ms = new Date(value).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return "";
  return relativeTime(ms);
}

function TrendCard({
  video,
  showEngagement = false,
}: {
  video: TrendVideo;
  showEngagement?: boolean;
}) {
  return (
    <a
      href={video.url}
      target="_blank"
      rel="noreferrer"
      className="card group flex flex-col p-3 transition-all hover:-translate-y-0.5 hover:border-forest/25 hover:shadow-[0_22px_44px_-30px_rgba(22,32,25,0.5)]"
    >
      <VideoThumb
        title={video.title}
        imageUrl={video.thumbnailUrl}
        seed={video.videoId}
        className="aspect-video w-full rounded-xl"
        compact
      />
      <div className="mt-3 min-w-0 flex-1">
        <p className="line-clamp-2 text-[13px] font-semibold leading-snug tracking-[-0.01em] group-hover:underline group-hover:underline-offset-4">
          {video.title}
        </p>
        <p className="mt-1 truncate text-[11px] text-muted">{video.channelTitle}</p>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-2.5 text-[11px] text-muted">
        <span className="inline-flex items-center gap-1">
          <Eye size={12} />
          {formatCompact(video.views)}
        </span>
        <span className="inline-flex items-center gap-1">
          <ThumbsUp size={12} />
          {formatCompact(video.likes)}
        </span>
        {video.durationSeconds > 0 ? (
          <span className="inline-flex items-center gap-1">
            <Clock3 size={12} />
            {formatSeconds(video.durationSeconds)}
          </span>
        ) : null}
        <span className="ml-auto">
          {showEngagement
            ? `${(video.engagement * 100).toFixed(1)}% engaged`
            : agoLabel(video.publishedAt)}
        </span>
      </div>
      <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-forest">
        Watch on YouTube
        <ArrowUpRight size={11} />
      </span>
    </a>
  );
}

function TrendSection({
  eyebrow,
  title,
  copy,
  icon: Icon,
  items,
  emptyText,
  showEngagement = false,
}: {
  eyebrow: string;
  title: string;
  copy: string;
  icon: typeof TrendingUp;
  items: TrendVideo[];
  emptyText: string;
  showEngagement?: boolean;
}) {
  return (
    <section className="mt-7">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="eyebrow">{eyebrow}</p>
          <h2 className="display mt-1.5 text-[1.9rem]">{title}</h2>
          <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-muted">{copy}</p>
        </div>
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-lime-soft text-forest">
          <Icon size={18} />
        </span>
      </div>

      {items.length > 0 ? (
        <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {items.map((video) => (
            <TrendCard
              key={video.videoId}
              video={video}
              showEngagement={showEngagement}
            />
          ))}
        </div>
      ) : (
        <div className="card mt-4 rounded-2xl border border-dashed border-line-strong px-5 py-8 text-center">
          <p className="font-display text-[1.3rem]">{emptyText}</p>
          <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-muted">
            Try a more specific niche or focus keyword in Pipeline settings, then
            refresh.
          </p>
        </div>
      )}
    </section>
  );
}

export default async function TrendsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const flash = flashFromSearch(params);
  const channel = getActiveChannel();
  if (!channel) redirect("/channels");

  const automation = getAutomation(channel.id);
  const trends = await getNicheTrends(channel.id);
  const hasResults =
    trends.newest.length > 0 || trends.top.length > 0 || trends.best.length > 0;

  return (
    <>
      <Flash flash={flash} />

      <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="eyebrow">
            <span className="h-1.5 w-1.5 rounded-full bg-forest" aria-hidden="true" />
            Trends · {channel.title}
          </p>
          <h1 className="display mt-3 max-w-3xl text-[clamp(2.6rem,4.8vw,4.2rem)]">
            What is winning in your niche right now.
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-soft sm:text-[15px]">
            VidPilot searches YouTube for your own niche and shows the newest,
            most viewed and best-engaged videos. Use them as ideas for your next
            upload.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
          <form action={refreshTrendsAction}>
            <input type="hidden" name="channelId" value={channel.id} />
            <SubmitButton className="btn btn-ghost" pendingLabel="Searching YouTube…">
              <RefreshCw size={15} />
              Refresh trends
            </SubmitButton>
          </form>
        </div>
      </header>

      <div className="mt-6 flex flex-wrap items-center gap-2 text-[11px] text-muted">
        <span className="chip chip-gray">
          Niche: {trends.query || automation.niche || "Not set"}
        </span>
        <span className="chip chip-gray">
          {automation.videoFormat === "short" ? "Shorts · 9:16" : "Long-form · 16:9"}
        </span>
        {trends.updatedAt ? <span>Updated {relativeTime(trends.updatedAt)}</span> : null}
        <Link
          href="/pipeline"
          className="link-underline inline-flex items-center gap-1 font-semibold text-ink-soft"
        >
          Change niche in settings
          <ArrowUpRight size={12} />
        </Link>
      </div>

      {trends.error ? (
        <div className="mt-4 flex items-start gap-2.5 rounded-2xl bg-amber-soft px-4 py-3 text-xs leading-relaxed text-[#7c5614]">
          <CircleAlert size={15} className="mt-0.5 shrink-0" />
          <span>{trends.error}</span>
        </div>
      ) : null}

      {!hasResults && !trends.error ? (
        <div className="card mt-6 flex flex-col items-start gap-3 p-7">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-lime-soft text-forest">
            <Sparkles size={21} />
          </span>
          <div>
            <h2 className="display text-[1.9rem]">No trend videos found yet.</h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-soft">
              Set a clear niche (for example “Stickman Party gameplay”) in Pipeline
              settings, then refresh. YouTube search returns nothing for an empty
              or too narrow phrase.
            </p>
          </div>
        </div>
      ) : null}

      {hasResults ? (
        <>
          <TrendSection
            eyebrow="Fresh"
            title="Newest"
            copy="Uploaded in the last 7 days in your niche. Watch what formats and hooks are getting attention early."
            icon={Sparkles}
            items={trends.newest}
            emptyText="No fresh videos in the last 7 days."
          />
          <TrendSection
            eyebrow="Most watched"
            title="Top videos"
            copy="The most viewed videos from the last 30 days in your niche."
            icon={Flame}
            items={trends.top}
            emptyText="No top videos found for this niche."
          />
          <TrendSection
            eyebrow="Best engagement"
            title="Best videos"
            copy="Videos with the highest share of likes and comments per view in the last 30 days."
            icon={TrendingUp}
            items={trends.best}
            emptyText="No engagement data for this niche yet."
            showEngagement
          />
        </>
      ) : null}

      <p className="mt-8 text-[11px] leading-relaxed text-muted">
        Source: YouTube Data API search by your niche phrase, cached for one hour to
        protect your API quota. Your own channel&apos;s videos are left out.
      </p>
    </>
  );
}
