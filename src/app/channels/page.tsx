import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import {
  AlertTriangle,
  ArrowUpRight,
  Bot,
  Check,
  CircleAlert,
  Info,
  Link2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Zap,
} from "lucide-react";
import ChannelAvatar from "@/components/ChannelAvatar";
import ConfirmDialogButton from "@/components/ConfirmDialogButton";
import CredentialsForm from "@/components/CredentialsForm";
import Flash from "@/components/Flash";
import SubmitButton from "@/components/SubmitButton";
import YoutubeGlyph from "@/components/YoutubeGlyph";
import { removeChannelAction, switchChannelAction } from "@/app/actions";
import { getAutomation, listChannels } from "@/lib/data";
import { workerStatus } from "@/lib/worker";
import { flashFromSearch } from "@/lib/notices";
import { getModelLabel, getRedirectUri } from "@/lib/settings";
import {
  getGoogleCredentials,
  getSavedGoogleClientId,
  getSavedGoogleSecret,
  hasSavedPixazoKey,
  isGoogleConfigured,
  isPixazoConfigured,
  pixazoKeySource,
} from "@/lib/credentials";
import {
  formatDays,
  formatRunDateTime,
  relativeTime,
} from "@/lib/schedule";
import { formatCompact } from "@/lib/format";
import type { Channel, FlashMessage } from "@/lib/types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Channels" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function SetupStep({
  index,
  children,
}: {
  index: number;
  children: React.ReactNode;
}) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[#efede4] text-[10px] font-bold text-ink-soft">
        {index}
      </span>
      <div className="min-w-0 text-xs leading-relaxed text-ink-soft">{children}</div>
    </li>
  );
}

function Code({ children }: { children: React.ReactNode }) {
  return (
    <code className="rounded-md bg-[#efede4] px-1.5 py-0.5 font-mono text-[10.5px] text-ink">
      {children}
    </code>
  );
}

function ChannelCard({
  channel,
  automation,
}: {
  channel: Channel;
  automation: ReturnType<typeof getAutomation>;
}) {
  const active = channel.isActive;
  return (
    <article
      className={`card flex flex-col p-5 sm:p-6 ${
        active ? "border-forest/35 ring-1 ring-forest/10" : ""
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3.5">
          <ChannelAvatar channel={channel} size="lg" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate font-display text-[1.65rem] leading-none tracking-[-0.025em]">
                {channel.title}
              </h2>
              {active ? <span className="chip chip-lime">Active</span> : null}
            </div>
            <p className="mt-1.5 truncate text-xs text-muted">
              {channel.handle || channel.customUrl || "YouTube channel"}
            </p>
          </div>
        </div>
        <YoutubeGlyph size={21} className="mt-1 shrink-0 text-[#df5a46]" />
      </div>

      <p className="mt-4 line-clamp-2 min-h-[2.5rem] text-[13px] leading-relaxed text-ink-soft">
        {channel.description ||
          "No channel description yet. It will fill in after the next analytics sync."}
      </p>

      <div className="mt-4 grid grid-cols-3 gap-2">
        {[
          { label: "Subscribers", value: formatCompact(channel.subscriberCount) },
          { label: "Total views", value: formatCompact(channel.viewCount) },
          { label: "Videos", value: formatCompact(channel.videoCount) },
        ].map((stat) => (
          <div key={stat.label} className="rounded-2xl bg-[#f8f6f0] px-3 py-3">
            <p className="text-[1.2rem] font-semibold leading-none tabular-nums tracking-[-0.02em]">
              {stat.value}
            </p>
            <p className="mt-1.5 text-[10px] text-muted">{stat.label}</p>
          </div>
        ))}
      </div>

      {channel.tokenStatus === "error" ? (
        <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-[#f2c5bb] bg-danger-soft px-3.5 py-3 text-xs leading-relaxed text-[#8d3827]">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <div className="min-w-0">
            <p className="font-semibold">Needs attention</p>
            <p className="mt-0.5 break-words">
              {channel.lastError ||
                "Google rejected the connection. Reconnect to refresh access."}
            </p>
          </div>
        </div>
      ) : null}

      <div className="mt-4 rounded-2xl bg-[#f8f6f0] px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 text-xs font-semibold">
            <span
              className={`h-2 w-2 rounded-full ${
                automation.enabled ? "bg-[#53a265]" : "bg-[#a1a9a3]"
              }`}
              aria-hidden="true"
            />
            Autopilot {automation.enabled ? "on" : "paused"}
          </span>
          <span className="text-[11px] text-muted">
            {automation.enabled && automation.nextRunAt
              ? `Next ${formatRunDateTime(automation.nextRunAt, automation.timezone)}`
              : "No schedule running"}
          </span>
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-muted">
          {automation.publishDays.length > 0
            ? `${automation.publishDays.length * automation.publishTimes.length}× / week · ${formatDays(automation.publishDays)} · ${automation.publishTimes.join(", ")} · ${automation.videoFormat === "short" ? "Shorts 9:16" : "Long-form 16:9"} · ${automation.privacyStatus} at upload`
            : "Pick publishing days in Pipeline to set the next run."}
        </p>
      </div>

      <div className="mt-auto pt-5">
        <div className="flex flex-wrap items-center gap-2">
          {active ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-[#f8f6f0] px-3.5 py-2 text-xs font-semibold text-ink-soft">
              <Check size={14} />
              Active channel
            </span>
          ) : (
            <form action={switchChannelAction}>
              <input type="hidden" name="channelId" value={channel.id} />
              <input type="hidden" name="redirectTo" value="/channels" />
              <SubmitButton className="btn btn-primary btn-sm" pendingLabel="Switching…">
                Make active
              </SubmitButton>
            </form>
          )}

          <a
            href={`/api/youtube/start?mode=reconnect&channelId=${channel.id}`}
            className={`btn btn-sm ${
              channel.tokenStatus === "error" ? "btn-primary" : "btn-ghost"
            }`}
          >
            <RefreshCw size={13} />
            Reconnect
          </a>

          <ConfirmDialogButton
            action={removeChannelAction}
            fields={{ channelId: channel.id }}
            title={`Remove ${channel.title}?`}
            message="This revokes VidPilot's Google access, deletes the stored tokens and removes this channel's jobs, analytics cache and automation from VidPilot. Videos already on YouTube stay live."
            confirmLabel="Remove channel"
            triggerClassName="btn btn-ghost btn-sm ml-auto text-danger"
          >
            <Trash2 size={13} />
            Remove
          </ConfirmDialogButton>
        </div>
        <p className="mt-3 text-[10px] leading-relaxed text-muted">
          Connected {relativeTime(channel.connectedAt)}
          <span className="mx-1.5 opacity-40">·</span>
          Last sync {channel.lastSyncedAt ? relativeTime(channel.lastSyncedAt) : "pending"}
          {channel.tokenStatus === "ok" ? " · Token active" : ""}
        </p>
      </div>
    </article>
  );
}

export default async function ChannelsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const channels = listChannels();
  const automations = new Map(
    channels.map((channel) => [channel.id, getAutomation(channel.id)]),
  );
  const googleReady = isGoogleConfigured();
  const pixazoReady = isPixazoConfigured();
  const googleSource = getGoogleCredentials().source;
  const savedClientId = getSavedGoogleClientId();
  const savedSecret = Boolean(getSavedGoogleSecret());
  const savedPixazoKey = hasSavedPixazoKey();
  const pixazoSource = pixazoKeySource();
  const worker = workerStatus();
  const modelLabel = getModelLabel();

  const headerList = await headers();
  const host =
    headerList.get("x-forwarded-host") || headerList.get("host") || "localhost:3000";
  const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  const proto =
    headerList.get("x-forwarded-proto") || (isLocal ? "http" : "https");
  const origin =
    process.env.APP_URL?.trim().replace(/\/+$/, "") || `${proto}://${host}`;
  const redirectUri = getRedirectUri(origin);

  const notices: Record<string, FlashMessage> = {
    connected: {
      type: "success",
      message:
        "YouTube channel connected and set as active. Autopilot settings are ready in Pipeline.",
    },
    reconnected: {
      type: "success",
      message:
        "YouTube channel reconnected with fresh Google credentials.",
    },
    removed: {
      type: "success",
      message:
        "Channel removed from VidPilot. Any videos already on YouTube stay live.",
    },
    google_keys_removed: {
      type: "success",
      message: "Saved Google keys removed.",
    },
    pixazo_key_removed: {
      type: "success",
      message: "Saved Pixazo key removed.",
    },
  };
  const errors: Record<string, string> = {
    oauth_not_configured:
      "Google keys are not saved yet. Add your Client ID and Client Secret in the setup section below, then connect again.",
    denied: "Google sign-in was cancelled. No channel was changed.",
    state_invalid:
      "The sign-in link expired or was already used. Try connecting again.",
    channel_mismatch:
      "That Google account returned a different channel than the one you chose to reconnect. Start again and pick the intended channel in Google's account chooser.",
    no_refresh_token:
      "Google did not return offline access. Remove VidPilot from your Google Account permissions, then connect again and approve every requested permission.",
    reconnect_unavailable:
      "Reconnect is only available for connected YouTube channels.",
    oauth_failed: "Google sign-in could not be completed.",
    no_channel: "Connect or add a channel first.",
  };
  const flash = flashFromSearch(params, { notices, errors });

  return (
    <>
      <Flash flash={flash} />

      <header className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="eyebrow">
            <span className="h-1.5 w-1.5 rounded-full bg-forest" aria-hidden="true" />
            Channels · Connections
          </p>
          <h1 className="display mt-3 max-w-3xl text-[clamp(2.7rem,5vw,4.4rem)]">
            Your channels, one autopilot.
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-ink-soft sm:text-[15px]">
            Connect YouTube with Google sign-in. Each channel keeps its own niche, schedule,
            queue and analytics. Switch the active channel in one click, reconnect when
            Google asks, or remove a channel and revoke access.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
          <a
            href={googleReady ? "/api/youtube/start?mode=new" : "#setup"}
            className={`btn ${googleReady ? "btn-primary" : "btn-soft"}`}
          >
            <YoutubeGlyph size={17} className="text-[#df5a46]" />
            {googleReady ? "Connect YouTube channel" : "YouTube setup guide"}
          </a>
        </div>
      </header>

      {channels.length === 0 ? (
        <section className="card mt-7 flex flex-col items-center px-6 py-12 text-center sm:py-16">
          <span className="grid h-14 w-14 place-items-center rounded-2xl bg-lime-soft text-forest">
            <Link2 size={24} />
          </span>
          <h2 className="display mt-5 text-[clamp(2rem,4vw,2.8rem)]">
            No channels connected.
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-ink-soft">
            Add your Google OAuth keys and Pixazo key below, then connect your YouTube
            channel. VidPilot uploads real videos and reads live analytics only.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <a
              href={googleReady ? "/api/youtube/start?mode=new" : "#setup"}
              className={`btn ${googleReady ? "btn-primary" : "btn-soft"}`}
            >
              <YoutubeGlyph size={17} className="text-[#df5a46]" />
              {googleReady ? "Connect YouTube channel" : "Open setup guide"}
            </a>
          </div>
        </section>
      ) : (
        <div className="mt-7 grid gap-4 lg:grid-cols-2">
          {channels.map((channel) => (
            <ChannelCard
              key={channel.id}
              channel={channel}
              automation={automations.get(channel.id) ?? getAutomation(channel.id)}
            />
          ))}

          <article className="relative flex min-h-[320px] flex-col items-start justify-between overflow-hidden rounded-[28px] border border-dashed border-line-strong bg-white/45 p-6 sm:p-7">
            <div
              className="pointer-events-none absolute -right-8 -top-8 h-40 w-40 rounded-full border-[18px] border-forest/[0.055]"
              aria-hidden="true"
            />
            <div className="relative">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-white text-ink shadow-sm">
                <Plus size={21} />
              </span>
              <h2 className="display mt-5 text-[1.9rem]">Connect another channel</h2>
              <p className="mt-2 max-w-md text-[13px] leading-relaxed text-ink-soft">
                Use a different Google account or brand channel. Pick the channel in
                Google&apos;s account chooser; VidPilot keeps its data separate.
              </p>
            </div>
            <div className="relative mt-6 flex flex-wrap gap-2">
              <a
                href={googleReady ? "/api/youtube/start?mode=new" : "#setup"}
                className={`btn ${googleReady ? "btn-primary" : "btn-soft"}`}
              >
                {googleReady ? "Connect YouTube" : "See setup steps"}
                <ArrowUpRight size={15} />
              </a>
            </div>
          </article>
        </div>
      )}

      <section id="setup" className="mt-10 scroll-mt-6">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="eyebrow">Setup</p>
            <h2 className="display mt-1.5 text-[2rem]">Connect the real services.</h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-soft">
              Paste your Google OAuth keys and Pixazo key here. VidPilot stores them
              encrypted in this app. Google sign-in connects the account without sharing a
              password.
            </p>
          </div>
        </div>

        <div className="mt-5 grid gap-4 xl:grid-cols-3">
          <article className="card flex flex-col p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-coral-soft text-[#c9553f]">
                  <YoutubeGlyph size={20} />
                </span>
                <div>
                  <p className="eyebrow">Step 1</p>
                  <h3 className="display mt-1 text-[1.55rem] leading-none">Google OAuth</h3>
                </div>
              </div>
              <span className={`chip ${googleReady ? "chip-green" : "chip-amber"}`}>
                {googleReady ? "Configured" : "Needs setup"}
              </span>
            </div>
            <p className="mt-4 text-xs leading-relaxed text-ink-soft">
              Lets users connect a channel, upload videos and read YouTube Analytics.
            </p>
            <ol className="mt-4 space-y-3">
              <SetupStep index={1}>
                Create a Google Cloud project. Enable{" "}
                <strong className="font-semibold text-ink">YouTube Data API v3</strong> and{" "}
                <strong className="font-semibold text-ink">YouTube Analytics API</strong>.
              </SetupStep>
              <SetupStep index={2}>
                Configure the OAuth consent screen (External). While the app is in testing,
                add your own Google account as a test user.
              </SetupStep>
              <SetupStep index={3}>
                Create an OAuth client ID of type{" "}
                <strong className="font-semibold text-ink">Web application</strong>.
              </SetupStep>
              <SetupStep index={4}>
                Add this Authorized redirect URI in Google Cloud:
                <span className="mt-2 block break-all rounded-xl border border-line bg-[#f8f6f0] px-3 py-2.5 font-mono text-[10.5px] leading-relaxed text-ink">
                  {redirectUri}
                </span>
              </SetupStep>
              <SetupStep index={5}>
                Paste the <strong className="font-semibold text-ink">Client ID</strong> and{" "}
                <strong className="font-semibold text-ink">Client Secret</strong> below and
                click Save Google keys.
              </SetupStep>
            </ol>
            {googleSource !== "none" ? (
              <p className="mt-4 text-[11px] text-muted">
                {googleSource === "app"
                  ? "Saved in this app. Saving new keys replaces them."
                  : "Using keys from server environment variables. Keys saved here replace them."}
              </p>
            ) : null}
            <CredentialsForm
              kind="google"
              savedClientId={savedClientId}
              hasSavedSecret={savedSecret}
            />
            <div className="mt-4 flex items-start gap-2 rounded-2xl bg-amber-soft px-3.5 py-3 text-[11px] leading-relaxed text-[#7c5614]">
              <Info size={14} className="mt-0.5 shrink-0" />
              <span>
                New Google Cloud projects may be limited to private uploads through the API
                until Google approves the project in a YouTube API audit. Request the audit
                before expecting public uploads.
              </span>
            </div>
            <p className="mt-4 break-words font-mono text-[10px] leading-relaxed text-muted">
              Scopes: youtube.upload · youtube.readonly · youtube.force-ssl ·
              yt-analytics.readonly
            </p>
          </article>

          <article className="card flex flex-col p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-lime-soft text-forest">
                  <Sparkles size={20} />
                </span>
                <div>
                  <p className="eyebrow">Step 2</p>
                  <h3 className="display mt-1 text-[1.55rem] leading-none">AI video</h3>
                </div>
              </div>
              <span className={`chip ${pixazoReady ? "chip-green" : "chip-amber"}`}>
                {pixazoReady ? "Configured" : "Needs setup"}
              </span>
            </div>
            <p className="mt-4 text-xs leading-relaxed text-ink-soft">
              {modelLabel} turns each storyboard scene into a short AI video clip with
              sound. VidPilot joins the clips with FFmpeg.
            </p>
            <ol className="mt-4 space-y-3">
              <SetupStep index={1}>
                Create an account at{" "}
                <a
                  href="https://www.pixazo.ai"
                  target="_blank"
                  rel="noreferrer"
                  className="link-underline font-medium text-ink"
                >
                  pixazo.ai
                </a>{" "}
                and add credits.
              </SetupStep>
              <SetupStep index={2}>
                Copy your subscription key from the Pixazo dashboard.
              </SetupStep>
              <SetupStep index={3}>
                Paste the subscription key below and click Save Pixazo key.
              </SetupStep>
              <SetupStep index={4}>
                Optional: set <Code>PIXAZO_VIDEO_PATH</Code> in the server environment to
                use a different text-to-video model on the same gateway. The default is{" "}
                <Code>magi-2/v1/text-to-video</Code>.
              </SetupStep>
            </ol>
            {pixazoSource !== "none" ? (
              <p className="mt-4 text-[11px] text-muted">
                {pixazoSource === "app"
                  ? "Saved in this app. Entering a new key replaces it."
                  : "Using PIXAZO_API_KEY from server environment variables. A key saved here replaces it."}
              </p>
            ) : null}
            <CredentialsForm kind="pixazo" hasSavedKey={savedPixazoKey} />
            <div className="mt-4 flex items-start gap-2 rounded-2xl bg-[#f8f6f0] px-3.5 py-3 text-[11px] leading-relaxed text-ink-soft">
              <Zap size={14} className="mt-0.5 shrink-0 text-forest" />
              <span>
                A long-form video renders 4 scenes; a Short renders 3. Each scene is a
                separate paid request. Check current model pricing before switching
                autopilot on.
              </span>
            </div>
            <p className="mt-4 text-[10.5px] leading-relaxed text-muted">
              FFmpeg must be available on the server to join scenes. Set{" "}
              <Code>FFMPEG_PATH</Code> if it is not on PATH.
            </p>
          </article>

          <article className="card flex flex-col p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-sky-soft text-[#3f63ad]">
                  <Bot size={20} />
                </span>
                <div>
                  <p className="eyebrow">Step 3</p>
                  <h3 className="display mt-1 text-[1.55rem] leading-none">Worker &amp; security</h3>
                </div>
              </div>
              <span className={`chip ${worker.started ? "chip-green" : "chip-amber"}`}>
                {worker.started ? "Running" : "Not detected"}
              </span>
            </div>
            <p className="mt-4 text-xs leading-relaxed text-ink-soft">
              The worker runs inside the app server. It queues due videos, renders them,
              uploads them and refreshes analytics without a browser open.
            </p>
            <ol className="mt-4 space-y-3">
              <SetupStep index={1}>
                Run <Code>npm run dev</Code> locally, or{" "}
                <Code>npm run build</Code> then <Code>npm start</Code> for production.
              </SetupStep>
              <SetupStep index={2}>
                Keep one long-running Node instance. The worker checks the queue every 4
                seconds and analytics every 15 minutes.
              </SetupStep>
              <SetupStep index={3}>
                Set <Code>APP_URL</Code> to this app&apos;s public URL. Current origin:
                <span className="mt-2 block break-all rounded-xl border border-line bg-[#f8f6f0] px-3 py-2.5 font-mono text-[10.5px] leading-relaxed text-ink">
                  {origin}
                </span>
              </SetupStep>
              <SetupStep index={4}>
                Set <Code>APP_ENCRYPTION_KEY</Code> to a long random secret so YouTube
                tokens are encrypted at rest. Without it, a local key is created in{" "}
                <Code>data/.encryption-key</Code>.
              </SetupStep>
              <SetupStep index={5}>
                Optional: set <Code>CRON_SECRET</Code> and call <Code>POST /api/cron</Code>{" "}
                with <Code>Authorization: Bearer &lt;secret&gt;</Code> from an external
                scheduler if your host sleeps.
              </SetupStep>
            </ol>
            <div className="mt-4 flex items-start gap-2 rounded-2xl bg-[#f8f6f0] px-3.5 py-3 text-[11px] leading-relaxed text-ink-soft">
              <ShieldCheck size={14} className="mt-0.5 shrink-0 text-forest" />
              <span>
                Google tokens and refresh tokens are encrypted with AES-256-GCM. Removing a
                channel revokes its Google grant and deletes its stored tokens and data.
              </span>
            </div>
          </article>
        </div>
      </section>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 rounded-[24px] border border-line bg-white/40 px-5 py-4 text-[11px] leading-relaxed text-muted">
        <p className="flex items-start gap-2">
          <CircleAlert size={14} className="mt-0.5 shrink-0" />
          Never share API keys in chat. Keys saved in this app are encrypted in its
          database and are never shown again.
        </p>
        <Link href="/pipeline" className="link-underline font-semibold text-ink-soft">
          Go to Pipeline
        </Link>
      </div>
    </>
  );
}
