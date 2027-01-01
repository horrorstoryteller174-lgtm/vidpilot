import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowUpRight, CircleCheck, PauseCircle } from "lucide-react";
import BrandMark from "./BrandMark";
import NavLinks from "./NavLinks";
import ChannelAvatar from "./ChannelAvatar";
import { formatRunDateTime, relativeTime } from "@/lib/schedule";
import type { Automation, Channel } from "@/lib/types";

interface AppShellProps {
  children: ReactNode;
  channels: Channel[];
  activeChannel?: Channel;
  automation?: Automation | null;
}

export default function AppShell({
  children,
  activeChannel,
  automation,
}: AppShellProps) {
  const nextRun = automation?.enabled ? automation.nextRunAt : null;

  return (
    <div className="min-h-screen lg:flex">
      <aside className="sticky top-0 hidden h-screen w-[268px] shrink-0 flex-col overflow-y-auto border-r border-white/[0.06] bg-forest-deep px-5 py-6 text-[#f5f1e7] lg:flex">
        <Link href="/" className="mb-9 flex items-center gap-3 px-1.5" aria-label="VidPilot overview">
          <BrandMark size={40} />
          <span>
            <span className="display block text-[1.7rem] leading-none">VidPilot</span>
            <span className="mt-1.5 block text-[9px] font-medium uppercase tracking-[0.24em] text-white/40">
              YouTube autopilot
            </span>
          </span>
        </Link>

        <p className="mb-3 px-3.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-white/35">
          Workspace
        </p>
        <NavLinks />

        <div className="mt-7 rounded-[22px] border border-white/[0.08] bg-white/[0.045] p-4">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-[12px] font-semibold text-white/85">
              {automation?.enabled ? (
                <CircleCheck size={15} className="text-lime" />
              ) : (
                <PauseCircle size={15} className="text-white/45" />
              )}
              Autopilot
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                automation?.enabled
                  ? "bg-lime/15 text-lime"
                  : "bg-white/[0.08] text-white/55"
              }`}
            >
              {automation?.enabled ? "On" : "Paused"}
            </span>
          </div>
          {automation?.enabled && nextRun ? (
            <>
              <p className="mt-3 text-[11px] uppercase tracking-[0.12em] text-white/35">
                Next drop
              </p>
              <p className="mt-1 text-[13px] font-medium text-white/90">
                {formatRunDateTime(nextRun, automation.timezone)}
              </p>
              <p className="mt-0.5 text-[11px] text-white/45">{relativeTime(nextRun)}</p>
            </>
          ) : (
            <p className="mt-2.5 text-[12px] leading-relaxed text-white/50">
              {automation
                ? "Turn it on in Pipeline to publish on a schedule."
                : "Connect a channel to start publishing."}
            </p>
          )}
        </div>

        <div className="mt-auto pt-7">
          {activeChannel ? (
            <div className="rounded-[22px] border border-white/[0.08] bg-white/[0.04] p-3.5">
              <div className="flex items-center gap-3">
                <ChannelAvatar channel={activeChannel} size="sm" />
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-white/95">
                    {activeChannel.title}
                  </p>
                  <p className="truncate text-[11px] text-white/45">
                    {activeChannel.handle || "YouTube channel"}
                  </p>
                </div>
              </div>
              <Link
                href="/channels"
                className="mt-3 flex items-center justify-between rounded-xl bg-white/[0.06] px-3 py-2 text-[11px] font-medium text-white/65 transition-colors hover:bg-white/[0.1] hover:text-white"
              >
                Switch or manage channels
                <ArrowUpRight size={13} />
              </Link>
            </div>
          ) : (
            <Link
              href="/channels"
              className="flex items-center justify-between rounded-[22px] border border-dashed border-white/20 px-4 py-3.5 text-[12px] text-white/60 transition-colors hover:border-lime/60 hover:text-white"
            >
              Connect a channel
              <ArrowUpRight size={14} />
            </Link>
          )}
          <p className="mt-4 px-1 text-[10px] leading-relaxed text-white/25">
            Plan · Render · Optimize · Publish · Learn
          </p>
        </div>
      </aside>

      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-line/80 bg-paper/85 backdrop-blur-xl lg:hidden">
          <div className="flex items-center justify-between px-4 pb-2.5 pt-3.5">
            <Link href="/" className="flex items-center gap-2.5">
              <BrandMark size={32} />
              <span className="display text-[1.35rem] leading-none">VidPilot</span>
            </Link>
            {activeChannel ? (
              <Link href="/channels" className="flex items-center gap-2 rounded-full border border-line bg-white/70 py-1 pl-1.5 pr-3 text-[12px] font-medium">
                <ChannelAvatar channel={activeChannel} size="sm" />
                <span className="max-w-[110px] truncate">{activeChannel.title}</span>
              </Link>
            ) : (
              <Link href="/channels" className="btn btn-primary btn-sm">
                Connect channel
              </Link>
            )}
          </div>
          <NavLinks variant="mobile" />
        </header>

        <main className="flex-1 px-4 pb-16 pt-6 sm:px-6 lg:px-9 lg:pt-9 xl:px-12">
          <div className="page-shell">{children}</div>
        </main>
      </div>
    </div>
  );
}
