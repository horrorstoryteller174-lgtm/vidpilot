export function currentTimeMs(): number {
  return Date.now();
}

export const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
export const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const DAY_LONG = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export const TIMEZONES = [
  "UTC",
  "America/Los_Angeles",
  "America/Denver",
  "America/Chicago",
  "America/New_York",
  "America/Sao_Paulo",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "Africa/Lagos",
  "Asia/Dubai",
  "Asia/Karachi",
  "Asia/Kolkata",
  "Asia/Dhaka",
  "Asia/Tashkent",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
];

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: number;
}

const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    try {
      formatter = new Intl.DateTimeFormat("en-US", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        weekday: "short",
        hourCycle: "h23",
      });
    } catch {
      formatter = getFormatter("UTC");
    }
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
}

export function safeTimeZone(timeZone: string | null | undefined): string {
  if (!timeZone) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format(0);
    return timeZone;
  } catch {
    return "UTC";
  }
}

function getZonedParts(ms: number, timeZone: string): ZonedParts {
  const parts = getFormatter(timeZone).formatToParts(new Date(ms));
  const values: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") values[part.type] = part.value;
  }
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour) % 24,
    minute: Number(values.minute),
    weekday: WEEKDAY_INDEX[values.weekday] ?? 0,
  };
}

function timezoneOffsetMs(ms: number, timeZone: string): number {
  const p = getZonedParts(ms, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  return asUtc - Math.floor(ms / 60000) * 60000;
}

function zonedDateTimeToMs(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): number {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const first = guess - timezoneOffsetMs(guess, timeZone);
  const second = guess - timezoneOffsetMs(first, timeZone);
  return second;
}

export function parseTime(value: string): { hour: number; minute: number } {
  const [h, m] = value.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return { hour: 17, minute: 0 };
  return {
    hour: Math.min(23, Math.max(0, Math.trunc(h))),
    minute: Math.min(59, Math.max(0, Math.trunc(m))),
  };
}

export function isValidTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value.trim());
}

/** Keeps valid HH:MM values, removes duplicates and sorts them from morning to night. */
export function sortTimes(times: string[]): string[] {
  return Array.from(new Set(times.map((time) => time.trim()).filter(isValidTime))).sort();
}

/** Finds the next matching weekday + wall-clock time in the channel's timezone. */
export function computeNextRun(
  days: number[],
  time: string,
  timeZoneInput: string,
  fromMs: number = Date.now(),
): number | null {
  const cleanDays = new Set(
    days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6),
  );
  if (cleanDays.size === 0) return null;

  const timeZone = safeTimeZone(timeZoneInput);
  const { hour, minute } = parseTime(time);
  const base = getZonedParts(fromMs, timeZone);
  const baseDayUtc = Date.UTC(base.year, base.month - 1, base.day);

  for (let offset = 0; offset <= 14; offset += 1) {
    const date = new Date(baseDayUtc + offset * 86_400_000);
    const weekday = date.getUTCDay();
    if (!cleanDays.has(weekday)) continue;
    const candidate = zonedDateTimeToMs(
      date.getUTCFullYear(),
      date.getUTCMonth() + 1,
      date.getUTCDate(),
      hour,
      minute,
      timeZone,
    );
    if (candidate > fromMs) return candidate;
  }
  return null;
}

/** Finds the earliest upcoming slot across several upload times on the selected days. */
export function computeNextRunTimes(
  days: number[],
  times: string[],
  timeZoneInput: string,
  fromMs: number = Date.now(),
): number | null {
  const cleanTimes = sortTimes(times);
  if (cleanTimes.length === 0) return null;
  let earliest: number | null = null;
  for (const time of cleanTimes) {
    const candidate = computeNextRun(days, time, timeZoneInput, fromMs);
    if (candidate !== null && (earliest === null || candidate < earliest)) {
      earliest = candidate;
    }
  }
  return earliest;
}

export function formatInTimeZone(
  ms: number,
  timeZoneInput: string,
  options: Intl.DateTimeFormatOptions,
): string {
  const timeZone = safeTimeZone(timeZoneInput);
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone, ...options }).format(
      new Date(ms),
    );
  } catch {
    return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options }).format(
      new Date(ms),
    );
  }
}

export function formatRunDate(ms: number, timeZone = "UTC"): string {
  return formatInTimeZone(ms, timeZone, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export function formatRunTime(ms: number, timeZone = "UTC"): string {
  return formatInTimeZone(ms, timeZone, {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatRunDateTime(ms: number, timeZone = "UTC"): string {
  return `${formatRunDate(ms, timeZone)} · ${formatRunTime(ms, timeZone)}`;
}

export function formatDateTimeLocal(ms: number, timeZone = "UTC"): string {
  return formatInTimeZone(ms, timeZone, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatDateOnly(ms: number, timeZone = "UTC"): string {
  return formatInTimeZone(ms, timeZone, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

export function relativeTime(ms: number, now = Date.now()): string {
  const diff = ms - now;
  const abs = Math.abs(diff);
  const minute = 60_000;
  const hour = 3_600_000;
  const day = 86_400_000;

  if (abs < minute) return diff >= 0 ? "in a moment" : "just now";
  let value: number;
  let unit: string;
  if (abs < hour) {
    value = Math.round(abs / minute);
    unit = "min";
  } else if (abs < day) {
    value = Math.round(abs / hour);
    unit = "hr";
  } else {
    value = Math.round(abs / day);
    unit = "day";
  }
  const plural = value === 1 ? "" : "s";
  return diff >= 0 ? `in ${value} ${unit}${plural}` : `${value} ${unit}${plural} ago`;
}

export function formatCountdown(ms: number, now = Date.now()): string {
  const diff = Math.max(0, ms - now);
  const totalHours = Math.floor(diff / 3_600_000);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  const minutes = Math.floor((diff % 3_600_000) / 60_000);
  if (days > 0) return `${days}d ${hours}h`;
  if (totalHours > 0) return `${totalHours}h ${minutes}m`;
  return `${Math.max(1, minutes)}m`;
}

export function formatDays(days: number[], long = false): string {
  const clean = DAY_ORDER.filter((d) => days.includes(d));
  if (clean.length === 0) return "No days selected";
  if (clean.length === 7) return "Every day";
  return clean.map((d) => (long ? DAY_LONG[d] : DAY_SHORT[d])).join(", ");
}

export function sortDays(days: number[]): number[] {
  return DAY_ORDER.filter((d) => days.includes(d));
}

export function formatDuration(seconds: number): string {
  const rounded = Math.max(0, Math.round(seconds));
  const m = Math.floor(rounded / 60);
  const s = rounded % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function parseYoutubeDuration(value: string): number {
  const match = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(value);
  if (!match) return 0;
  const [, d, h, m, s] = match;
  return (
    Number(d ?? 0) * 86400 +
    Number(h ?? 0) * 3600 +
    Number(m ?? 0) * 60 +
    Number(s ?? 0)
  );
}
