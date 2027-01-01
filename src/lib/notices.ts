import type { FlashMessage } from "./types";

export function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Converts URL notice/error parameters into a flash banner model. */
export function flashFromSearch(
  params: Record<string, string | string[] | undefined>,
  options: {
    notices?: Record<string, FlashMessage>;
    errors?: Record<string, string>;
  } = {},
): FlashMessage | null {
  const error = firstParam(params.error);
  if (error) {
    const detail = firstParam(params.detail);
    const base = options.errors?.[error] ?? error;
    return {
      type: "error",
      message: detail && detail !== base ? `${base} ${detail}` : base,
    };
  }

  const notice = firstParam(params.notice);
  if (!notice) return null;
  if (options.notices?.[notice]) return options.notices[notice];

  const fallback: Record<string, string> = {
    applied: firstParam(params.detail) || "Action applied to your automation.",
    dismissed: "Suggestion dismissed. The system will not bring it back unless the data changes.",
    coach: "Coach experiment added to the render queue.",
    created: "Video created. The worker will start it within a few seconds.",
    uploaded: "Recording received. VidPilot edits the video now and keeps it in Ready until you press upload.",
    publishing: "Upload to YouTube started. This page updates itself when it finishes.",
    retry: "Job queued for another attempt.",
    deleted: "Job removed from this dashboard. Any upload on YouTube stays live.",
    removed: "Channel removed from VidPilot.",
    connected: "YouTube channel connected. Analytics are syncing in the background.",
    reconnected: "YouTube channel reconnected with fresh credentials.",
    analytics_refreshed: "Analytics refreshed from YouTube.",
    monitor_refreshed: "Live channel status refreshed from YouTube.",
    trends_refreshed: "Trends refreshed from YouTube.",
    worker_checked: "Schedule checked. Due jobs are now in the queue.",
    already_handled: "That suggestion was already handled."
  };
  return { type: "success", message: fallback[notice] ?? "Done." };
}
