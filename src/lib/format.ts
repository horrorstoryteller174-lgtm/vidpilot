import type { Job, JobStatus } from "./types";

export const numberFormatter = new Intl.NumberFormat("en-US");
export const compactFormatter = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

export function formatNumber(value: number): string {
  return numberFormatter.format(Math.round(value));
}

export function formatCompact(value: number): string {
  return compactFormatter.format(value);
}

export function formatWatchTime(minutes: number): string {
  const hours = minutes / 60;
  if (hours >= 1000) return `${compactFormatter.format(hours)} hrs`;
  if (hours >= 100) return `${Math.round(hours)} hrs`;
  if (hours >= 10) return `${hours.toFixed(0)} hrs`;
  if (hours >= 1) return `${hours.toFixed(1)} hrs`;
  return `${Math.round(minutes)} min`;
}

export function formatHours(minutes: number): string {
  const hours = minutes / 60;
  if (hours >= 100) return formatNumber(hours);
  return hours.toFixed(1);
}

export function formatSeconds(seconds: number): string {
  const rounded = Math.max(0, Math.round(seconds));
  const m = Math.floor(rounded / 60);
  const s = rounded % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export interface DeltaInfo {
  value: number;
  label: string;
  direction: "up" | "down" | "flat";
  positive: boolean;
}

export function deltaInfo(current: number, previous: number): DeltaInfo {
  if (!previous && !current) {
    return { value: 0, label: "No change", direction: "flat", positive: true };
  }
  if (!previous) {
    return { value: 100, label: "New", direction: "up", positive: true };
  }
  const raw = ((current - previous) / Math.abs(previous)) * 100;
  const value = Math.round(raw * 10) / 10;
  if (Math.abs(value) < 0.05) {
    return { value: 0, label: "0.0%", direction: "flat", positive: true };
  }
  return {
    value,
    label: `${value > 0 ? "+" : ""}${value.toFixed(1)}%`,
    direction: value > 0 ? "up" : "down",
    positive: value > 0,
  };
}

export const JOB_STATUS_META: Record<
  JobStatus,
  { label: string; className: string; dot: string }
> = {
  queued: { label: "Queued", className: "chip chip-blue", dot: "#4f7fca" },
  scripting: { label: "Scripting", className: "chip chip-violet", dot: "#7e6bd8" },
  generating: { label: "Rendering", className: "chip chip-amber", dot: "#d9962f" },
  uploading: { label: "Uploading", className: "chip chip-blue", dot: "#4f7fca" },
  ready: { label: "Ready", className: "chip chip-green", dot: "#2f7d6b" },
  published: { label: "Published", className: "chip chip-green", dot: "#3f8a54" },
  failed: { label: "Failed", className: "chip chip-red", dot: "#bf4936" },
};

export function statusMeta(status: string) {
  return JOB_STATUS_META[status as JobStatus] ?? JOB_STATUS_META.queued;
}

export function scoreMeta(score: number): { label: string; className: string } {
  if (score >= 85) return { label: "Strong", className: "chip chip-green" };
  if (score >= 65) return { label: "Good", className: "chip chip-amber" };
  return { label: "Needs work", className: "chip chip-red" };
}

export const THUMB_GRADIENTS = [
  "linear-gradient(135deg, #10261d 0%, #2b6a4f 56%, #c9f36c 100%)",
  "linear-gradient(135deg, #1a2348 0%, #5d4c9a 52%, #f29a7e 100%)",
  "linear-gradient(135deg, #402521 0%, #b8593f 52%, #f5ca92 100%)",
  "linear-gradient(135deg, #0f2f38 0%, #2d7186 54%, #c9ece5 100%)",
  "linear-gradient(135deg, #3b2c1a 0%, #b5863d 55%, #f4e2b8 100%)",
  "linear-gradient(135deg, #2c1937 0%, #7a3d7a 52%, #f3b7c6 100%)",
];

export function gradientFor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return THUMB_GRADIENTS[hash % THUMB_GRADIENTS.length];
}

export function avatarsGradient(seed: string): string {
  const palettes = [
    "linear-gradient(140deg, #c9f36c, #6fb787)",
    "linear-gradient(140deg, #f6c58a, #e87358)",
    "linear-gradient(140deg, #a9c6f8, #6d7fe0)",
    "linear-gradient(140deg, #f1bfd7, #9a6bd0)",
    "linear-gradient(140deg, #f4dfaa, #a6a35a)",
  ];
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 33 + seed.charCodeAt(i)) >>> 0;
  }
  return palettes[hash % palettes.length];
}

export function initialsFrom(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "VP";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export function jobThumbnailUrl(job: Pick<Job, "id" | "thumbnailPath" | "updatedAt">): string | null {
  if (!job.thumbnailPath) return null;
  return `/api/media/${job.id}/thumbnail.jpg?v=${job.updatedAt}`;
}

export function jobVideoUrl(job: Pick<Job, "id" | "mediaPath" | "updatedAt">): string | null {
  if (!job.mediaPath) return null;
  return `/api/media/${job.id}/video.mp4?v=${job.updatedAt}`;
}

export function coachKindLabel(kind: string): string {
  const labels: Record<string, string> = {
    focus: "Topic focus",
    format: "Video format",
    cadence: "Publishing rhythm",
    experiment: "Title experiment",
    seo: "SEO review",
  };
  return labels[kind] ?? "Coach action";
}

export function coachActionCta(kind: string): string {
  const labels: Record<string, string> = {
    focus: "Use this focus",
    format: "Apply this format",
    cadence: "Apply this schedule",
    experiment: "Make this video",
    seo: "Mark complete",
  };
  return labels[kind] ?? "Apply action";
}

export function signedNumber(value: number): string {
  return `${value >= 0 ? "+" : "−"}${formatNumber(Math.abs(value))}`;
}
