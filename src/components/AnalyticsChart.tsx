"use client";

import { useState } from "react";
import AreaChart, { type ChartValueKind } from "./AreaChart";
import type { AnalyticsDay } from "@/lib/types";
import { formatCompact, formatNumber, formatWatchTime } from "@/lib/format";

type MetricKey = "views" | "watch" | "subscribers";

const METRICS: {
  key: MetricKey;
  label: string;
  color: string;
  kind: ChartValueKind;
  unit: string;
}[] = [
  { key: "views", label: "Views", color: "#2f7d59", kind: "views", unit: "views" },
  { key: "watch", label: "Watch time", color: "#d9962f", kind: "minutes", unit: "" },
  { key: "subscribers", label: "Subscribers", color: "#5d7fd4", kind: "subscribers", unit: "gained" },
];

function shortDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export default function AnalyticsChart({ series }: { series: AnalyticsDay[] }) {
  const [metric, setMetric] = useState<MetricKey>("views");
  const meta = METRICS.find((item) => item.key === metric) ?? METRICS[0];

  const data = series.map((day) => {
    const label = shortDate(day.date);
    return {
      label,
      shortLabel: label,
      value:
        metric === "views"
          ? day.views
          : metric === "watch"
            ? day.watchMinutes
            : day.subscribers,
    };
  });

  const total = data.reduce((sum, point) => sum + point.value, 0);
  const totalLabel =
    metric === "views"
      ? `${formatNumber(total)} views`
      : metric === "watch"
        ? `${formatWatchTime(total)} watched`
        : `+${formatCompact(total)} subscribers`;

  return (
    <div>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="eyebrow">Audience trend</p>
          <h2 className="display mt-1.5 text-[1.8rem]">The last 28 days</h2>
          <p className="mt-1.5 text-sm text-muted">{totalLabel} in this window</p>
        </div>
        <div
          className="inline-flex w-fit shrink-0 rounded-full bg-[#f0ede4] p-1"
          role="group"
          aria-label="Choose chart metric"
        >
          {METRICS.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-pressed={metric === item.key}
              onClick={() => setMetric(item.key)}
              className={`rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition-all ${
                metric === item.key
                  ? "bg-surface text-ink shadow-sm"
                  : "text-muted hover:text-ink"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-6">
        <AreaChart
          data={data}
          color={meta.color}
          valueKind={meta.kind}
          unitLabel={meta.unit}
          height={460}
        />
      </div>
    </div>
  );
}
