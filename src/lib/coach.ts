import { getDb } from "./db";
import { getAutomation, makeCoachAction } from "./data";
import { formatDays, sortDays } from "./schedule";
import type {
  AnalyticsSnapshot,
  Automation,
  CoachActionKind,
  CoachPayload,
} from "./types";

export interface CoachSuggestion {
  actionKey: string;
  kind: CoachActionKind;
  title: string;
  description: string;
  rationale: string;
  impact: string;
  payload: CoachPayload;
}

const compact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

function shorten(value: string, max: number): string {
  const clean = value.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${cut.slice(0, space > 20 ? space : max - 1).trim()}…`;
}

function lowerFirst(value: string): string {
  return value ? value.charAt(0).toLowerCase() + value.slice(1) : value;
}

function percentChange(current: number, previous: number): number {
  if (!previous) return current > 0 ? 100 : 0;
  return ((current - previous) / previous) * 100;
}

/**
 * Turns real analytics into a small set of concrete actions. Every suggestion
 * maps to something the automation can change or a video it can make.
 */
export function buildCoachSuggestions(
  snapshot: AnalyticsSnapshot,
  automation: Automation,
): CoachSuggestion[] {
  const suggestions: CoachSuggestion[] = [];
  const totals = snapshot.totals;
  const top = snapshot.topVideos[0];
  const viewsChange = percentChange(totals.views, snapshot.previous.views);

  if (top) {
    const shortTitle = shorten(top.title, 44);
    suggestions.push({
      actionKey: `follow-up-${top.videoId}`,
      kind: "focus",
      title: `Follow up on “${shortTitle}”`,
      description: `Make the next video a companion piece to your top performer. Keep the same core idea, answer the next question a viewer would ask, and link the two videos from each description.`,
      rationale: `This is your top recent video: ${compact.format(top.views)} views and ${top.avgViewPercentage.toFixed(1)}% average view percentage.`,
      impact: "High impact",
      payload: { focus: lowerFirst(shortTitle.replace(/…$/, "")) },
    });
  }

  if (
    automation.videoFormat === "long" &&
    totals.avgViewPercentage > 0 &&
    totals.avgViewPercentage < 52
  ) {
    suggestions.push({
      actionKey: "test-shorts-pacing",
      kind: "format",
      title: "Test one Short to lift average view percentage",
      description:
        "Switch the next upload to a 9:16 Short. Keep one idea, one visual hook, and a 15–20 second pace. Compare retention with your long-form average.",
      rationale: `Average view percentage is ${totals.avgViewPercentage.toFixed(1)}% over the last ${snapshot.period.days} days. A tighter edit is a low-cost way to test faster pacing.`,
      impact: "High impact",
      payload: { format: "short" },
    });
  }

  if (automation.publishDays.length < 3) {
    const expanded = sortDays([
      ...new Set([...automation.publishDays, 2, 4, 6, 0]),
    ]).slice(0, 3);
    if (expanded.length > automation.publishDays.length) {
      suggestions.push({
        actionKey: "cadence-three-per-week",
        kind: "cadence",
        title: "Post three times a week",
        description: `Move from ${automation.publishDays.length} to ${expanded.length} uploads per week. The system will publish on ${formatDays(expanded)} at ${automation.publishTimes.join(", ")}.`,
        rationale:
          "A steady three-day rhythm gives YouTube more chances to test your videos with new viewers without stretching your production budget.",
        impact: "Medium impact",
        payload: { days: expanded },
      });
    }
  }

  if (viewsChange < -5 || suggestions.length < 2) {
    const focus = top
      ? lowerFirst(shorten(top.title, 44).replace(/…$/, ""))
      : automation.focusKeyword || "your niche";
    suggestions.push({
      actionKey: "question-led-title",
      kind: "experiment",
      title: "Test a question-led title",
      description:
        "Let the system make one video with an open-question title, then compare its click-through rate with your usual style for 14 days.",
      rationale:
        viewsChange < -5
          ? `Views are ${Math.abs(viewsChange).toFixed(0)}% below the previous ${snapshot.period.days}-day period. A question title creates an open loop in search and suggested feeds.`
          : "Question titles create an open loop in search results and suggested feeds. Run one test before changing the whole channel.",
      impact: "Medium impact",
      payload: { topic: `Why ${focus} feels harder than it looks` },
    });
  }

  if (suggestions.length < 2 && top) {
    suggestions.push({
      actionKey: "series-from-top-video",
      kind: "focus",
      title: "Turn the top performer into a series",
      description:
        "Plan the next upload as part two of your best recent video. Reuse the visual style and title pattern that already works.",
      rationale: `${compact.format(top.views)} views show clear demand for this topic. A second part is the simplest next bet.`,
      impact: "Medium impact",
      payload: { focus: lowerFirst(shorten(top.title, 40).replace(/…$/, "")) },
    });
  }

  return suggestions.slice(0, 4);
}

export function syncCoachActions(
  channelId: string,
  snapshot: AnalyticsSnapshot,
): number {
  const automation = getAutomation(channelId);
  const suggestions = buildCoachSuggestions(snapshot, automation);
  for (const suggestion of suggestions) {
    makeCoachAction(channelId, suggestion);
  }

  const db = getDb();
  const keys = suggestions.map((suggestion) => suggestion.actionKey);
  if (keys.length === 0) {
    db.prepare(
      "DELETE FROM coach_actions WHERE channel_id = ? AND status = 'recommended'",
    ).run(channelId);
  } else {
    const placeholders = keys.map(() => "?").join(",");
    db.prepare(
      `DELETE FROM coach_actions WHERE channel_id = ? AND status = 'recommended' AND action_key NOT IN (${placeholders})`,
    ).run(channelId, ...keys);
  }
  return suggestions.length;
}
