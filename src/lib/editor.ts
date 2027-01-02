import type { VideoFormat } from "./types";

export interface SplitPart {
  index: number;
  /** Start time in the source video (seconds). */
  start: number;
  /** End time in the source video (seconds). */
  end: number;
}

const MIN_PART_SECONDS = 120; // 2:00
const MAX_PART_SECONDS = 180; // 3:00
const SHORT_SECONDS = 58;

function seededRandom(seed: number): () => number {
  let state = (Math.abs(Math.trunc(seed)) % 4294967296) || 1;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Splits a long source into as many finished videos as possible where every
 * video is between 2:00 and 3:00. Part lengths are random whole seconds, so
 * two parts are rarely the same length (e.g. 2:07, 2:41, 2:32).
 */
export function planSplitParts(
  durationSeconds: number,
  format: VideoFormat,
  seed: number,
): SplitPart[] {
  const duration = Math.floor(durationSeconds);
  if (!Number.isFinite(duration) || duration < 1) {
    return [{ index: 0, start: 0, end: Math.max(1, durationSeconds) }];
  }
  if (format === "short") {
    return [{ index: 0, start: 0, end: Math.min(duration, SHORT_SECONDS) }];
  }
  if (duration <= MAX_PART_SECONDS) {
    return [{ index: 0, start: 0, end: duration }];
  }

  const random = seededRandom(seed);
  const count = Math.max(1, Math.floor(duration / MIN_PART_SECONDS));
  if (count === 1) {
    // 3:00 to 4:00 source: one video, random length inside 2:00-3:00.
    const target = Math.round(MIN_PART_SECONDS + random() * (MAX_PART_SECONDS - MIN_PART_SECONDS));
    return [{ index: 0, start: 0, end: Math.min(duration, target) }];
  }

  const parts: SplitPart[] = [];
  let cursor = 0;
  let remaining = duration;
  for (let i = 0; i < count; i += 1) {
    const left = count - i - 1;
    if (left === 0) {
      parts.push({ index: i, start: cursor, end: cursor + remaining });
      break;
    }
    const low = Math.max(MIN_PART_SECONDS, remaining - left * MAX_PART_SECONDS);
    const high = Math.min(MAX_PART_SECONDS, remaining - left * MIN_PART_SECONDS);
    let length = Math.round(low + random() * (high - low));
    length = Math.max(low, Math.min(high, length));
    parts.push({ index: i, start: cursor, end: cursor + length });
    cursor += length;
    remaining -= length;
  }
  return parts;
}

/** Picks non-overlapping "wow" moments from audio loudness windows. */
export function pickHighlightTimes(input: {
  scores: number[];
  durationSeconds: number;
  windowSeconds?: number;
  seed: number;
  format: VideoFormat;
  avoidUntil?: number;
  maxCount?: number;
}): number[] {
  const window = input.windowSeconds ?? 2;
  const duration = input.durationSeconds;
  if (duration < 12) return [];
  const random = seededRandom(input.seed);
  const avoidUntil = input.avoidUntil ?? 0;
  const maxCount = input.maxCount ?? (input.format === "short" ? 2 : Math.max(1, Math.min(6, Math.floor(duration / 70))));
  const firstAllowed = Math.max(avoidUntil + 6, 8);
  const lastAllowed = duration - 5;
  if (lastAllowed <= firstAllowed) return [];

  const candidates: { time: number; score: number }[] = [];
  const usable = input.scores.some((score) => score > -119);
  if (usable) {
    for (let i = 0; i < input.scores.length; i += 1) {
      const score = input.scores[i];
      if (score <= -119) continue;
      // Keep the moment away from the very start and end; use the middle of the window.
      const time = i * window + window / 2;
      if (time < firstAllowed || time > lastAllowed) continue;
      // Prefer local spikes over long steady loudness.
      const prev = input.scores[i - 1] ?? score;
      const next = input.scores[i + 1] ?? score;
      const spike = Math.max(0, score - (prev + next) / 2);
      candidates.push({ time, score: score * 0.65 + spike * 1.8 + random() * 1.5 });
    }
  }
  if (candidates.length === 0) {
    const span = lastAllowed - firstAllowed;
    const slot = span / (maxCount + 1);
    for (let i = 1; i <= maxCount; i += 1) {
      candidates.push({
        time: firstAllowed + slot * i + (random() - 0.5) * Math.min(10, slot * 0.4),
        score: 1,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score || a.time - b.time);
  const chosen: number[] = [];
  const minGap = Math.max(12, Math.floor(duration / (maxCount + 2)));
  for (const candidate of candidates) {
    if (chosen.length >= maxCount) break;
    if (chosen.some((time) => Math.abs(time - candidate.time) < minGap)) continue;
    chosen.push(candidate.time);
  }
  return chosen.map((time) => Math.round(time * 10) / 10).sort((a, b) => a - b);
}

const HYPE_LINES = [
  "WAIT FOR IT",
  "LOOK AT THIS",
  "NO WAY",
  "WOW MOMENT",
  "HERE IT IS",
  "CRAZY",
  "UNREAL",
  "CHECK THIS OUT",
  "WHAT A MOVE",
  "INSANE",
  "TOO GOOD",
  "LET'S GO",
];

function cleanText(value: string): string {
  return value
    .replace(/\.[a-z0-9]{2,5}$/i, " ")
    .replace(/[_]+/g, " ")
    .replace(/[^\p{L}\p{N}\s'’-]+/gu, " ")
    .replace(/\b(vidpilot|screen recording|screen record|recording|1080p|720p|4k|full video|gameplay)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function meaningfulWords(value: string): string[] {
  return cleanText(value)
    .split(/\s+/)
    .filter((word) => word.length > 1 && !/^\d+$/.test(word) && !/^video$/i.test(word))
    .map((word) => word.toUpperCase());
}

/** Builds the hook and the short caption lines shown at highlight moments. */
export function buildOverlayTexts(input: {
  topic: string;
  title: string;
  seed: number;
}): { hook: string; captions: string[] } {
  const topicWords = meaningfulWords(input.topic);
  const titleWords = meaningfulWords(input.title);
  const sourceWords = topicWords.length > 0 ? topicWords : titleWords;
  const hook = sourceWords.slice(0, 3).join(" ") || "WATCH THIS";

  const random = seededRandom(input.seed + 977);
  const start = Math.floor(random() * HYPE_LINES.length);
  const captions: string[] = [];
  for (let i = 0; i < HYPE_LINES.length; i += 1) {
    const line = HYPE_LINES[(start + i) % HYPE_LINES.length];
    if (line === hook) continue;
    captions.push(line);
    if (captions.length >= 6) break;
  }
  return { hook, captions };
}

/** Wraps a text into at most two short lines for ASS subtitles. */
export function wrapOverlayText(text: string, maxChars: number): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "";
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if ((current + " " + word).length <= maxChars) {
      current += " " + word;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 2).join("\\N");
}
