export const YOUTUBE_SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/youtube.force-ssl",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
];

export const YOUTUBE_CATEGORIES = [
  { id: "27", label: "Education" },
  { id: "28", label: "Science & Technology" },
  { id: "22", label: "People & Blogs" },
  { id: "26", label: "Howto & Style" },
  { id: "24", label: "Entertainment" },
  { id: "20", label: "Gaming" },
  { id: "17", label: "Sports" },
  { id: "25", label: "News & Politics" },
  { id: "10", label: "Music" },
  { id: "23", label: "Comedy" },
];

export const TONES = [
  "Cinematic explainer",
  "Calm documentary",
  "Energetic and bold",
  "Warm storytelling",
  "Clean and minimal",
];

export const FORMAT_LABELS: Record<string, string> = {
  long: "Long-form · 16:9",
  short: "Shorts · 9:16",
};

export function getRedirectUri(origin?: string): string {
  if (process.env.GOOGLE_REDIRECT_URI?.trim()) {
    return process.env.GOOGLE_REDIRECT_URI.trim();
  }
  const base = (origin || process.env.APP_URL?.trim() || "http://localhost:3000").replace(
    /\/+$/,
    "",
  );
  return `${base}/api/youtube/callback`;
}

export function getModelLabel(): string {
  const path = process.env.PIXAZO_VIDEO_PATH || "magi-2/v1/text-to-video";
  if (path.startsWith("magi-2")) return "Magi 2";
  if (path.startsWith("flux-3-1")) return "FLUX 3.1 Video";
  if (path.startsWith("flux-3-max")) return "FLUX 3 Max";
  return "Pixazo video";
}
