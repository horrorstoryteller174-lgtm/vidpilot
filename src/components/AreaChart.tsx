"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  formatNumber,
  formatSeconds,
  formatWatchTime,
} from "@/lib/format";

export interface AreaChartPoint {
  label: string;
  shortLabel?: string;
  value: number;
}

export type ChartValueKind =
  | "views"
  | "minutes"
  | "subscribers"
  | "percent"
  | "seconds";

function niceMax(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 10;
  const exponent = Math.floor(Math.log10(value));
  const base = 10 ** exponent;
  const fraction = value / base;
  const step = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return step * base;
}

function compactAxis(value: number): string {
  if (value === 0) return "0";
  if (value < 1000) return String(Math.round(value));
  if (value < 1_000_000) {
    const k = value / 1000;
    return `${Number.isInteger(k) ? k : k.toFixed(1)}K`;
  }
  return `${(value / 1_000_000).toFixed(1)}M`;
}

function formatValue(value: number, kind: ChartValueKind): string {
  switch (kind) {
    case "minutes":
      return formatWatchTime(value);
    case "seconds":
      return formatSeconds(value);
    case "percent":
      return `${value.toFixed(1)}%`;
    case "subscribers":
    case "views":
    default:
      return formatNumber(value);
  }
}

function smoothPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return "";
  return points.reduce((path, point, index) => {
    if (index === 0) return `M ${point.x.toFixed(2)} ${point.y.toFixed(2)}`;
    const previous = points[index - 1];
    const midX = ((previous.x + point.x) / 2).toFixed(2);
    return `${path} C ${midX} ${previous.y.toFixed(2)}, ${midX} ${point.y.toFixed(2)}, ${point.x.toFixed(2)} ${point.y.toFixed(2)}`;
  }, "");
}

export default function AreaChart({
  data,
  color = "#2f7d59",
  valueKind = "views",
  height = 280,
  unitLabel,
}: {
  data: AreaChartPoint[];
  color?: string;
  valueKind?: ChartValueKind;
  height?: number;
  unitLabel?: string;
}) {
  const rawId = useId();
  const gradientId = `area-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [hover, setHover] = useState<number | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [plotWidthPx, setPlotWidthPx] = useState(820);

  useEffect(() => {
    const element = wrapperRef.current;
    if (!element) return;
    const update = () => {
      const next = Math.round(element.clientWidth);
      if (next > 0) setPlotWidthPx(Math.max(260, next));
    };
    update();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const compact = plotWidthPx < 480;
  const width = plotWidthPx;
  const svgHeight = compact ? Math.min(height, 240) : height;
  const padding = {
    left: compact ? 34 : 48,
    right: compact ? 8 : 14,
    top: 20,
    bottom: 28,
  };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = svgHeight - padding.top - padding.bottom;
  const safeData = data.length > 0 ? data : [{ label: "", value: 0 }];
  const maxValue = niceMax(Math.max(...safeData.map((point) => point.value), 0));
  const baseY = padding.top + plotHeight;

  const points = safeData.map((point, index) => {
    const x =
      safeData.length === 1
        ? padding.left + plotWidth / 2
        : padding.left + (index / (safeData.length - 1)) * plotWidth;
    const y = padding.top + plotHeight - (Math.max(0, point.value) / maxValue) * plotHeight;
    return { x, y };
  });

  const linePath = smoothPath(points);
  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(2)} ${baseY} L ${points[0].x.toFixed(2)} ${baseY} Z`;
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const labelIndices = Array.from(
    new Set(
      safeData.length <= 5
        ? safeData.map((_, index) => index)
        : [0, 1, 2, 3, 4].map((step) => Math.round((step / 4) * (safeData.length - 1))),
    ),
  );
  const active = hover !== null ? safeData[hover] : null;

  const handleMove = (event: React.MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || safeData.length === 0) return;
    const x = ((event.clientX - rect.left) / rect.width) * width;
    const ratio = Math.min(1, Math.max(0, (x - padding.left) / plotWidth));
    setHover(Math.round(ratio * (safeData.length - 1)));
  };

  return (
    <div ref={wrapperRef} className="relative w-full">
      <svg
        viewBox={`0 0 ${width} ${svgHeight}`}
        width={width}
        height={svgHeight}
        className="block h-auto max-w-full touch-pan-y select-none"
        role="img"
        aria-label={`Line chart${unitLabel ? ` of ${unitLabel}` : ""} over ${safeData.length} days`}
        onMouseMove={handleMove}
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.26" />
            <stop offset="100%" stopColor={color} stopOpacity="0.015" />
          </linearGradient>
        </defs>

        {ticks.map((tick) => {
          const y = padding.top + plotHeight - tick * plotHeight;
          return (
            <g key={tick}>
              <line
                x1={padding.left}
                x2={width - padding.right}
                y1={y}
                y2={y}
                stroke="#e8e4d9"
                strokeWidth="1"
                strokeDasharray={tick === 0 ? "0" : "3 5"}
              />
              <text
                x={padding.left - (compact ? 7 : 10)}
                y={y + 3.5}
                textAnchor="end"
                fontSize={compact ? 9.5 : 10}
                fill="#8a938c"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {compactAxis(tick * maxValue)}
              </text>
            </g>
          );
        })}

        <path d={areaPath} fill={`url(#${gradientId})`} />
        <path
          d={linePath}
          fill="none"
          stroke={color}
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {labelIndices.map((index) => (
          <text
            key={index}
            x={points[index].x}
            y={svgHeight - 7}
            textAnchor={index === 0 ? "start" : index === safeData.length - 1 ? "end" : "middle"}
            fontSize={compact ? 9.5 : 10}
            fill="#8a938c"
          >
            {safeData[index].shortLabel ?? safeData[index].label}
          </text>
        ))}

        {hover !== null ? (
          <g pointerEvents="none">
            <line
              x1={points[hover].x}
              x2={points[hover].x}
              y1={padding.top}
              y2={baseY}
              stroke="#17251d"
              strokeOpacity="0.22"
              strokeDasharray="3 4"
            />
            <circle
              cx={points[hover].x}
              cy={points[hover].y}
              r="5.2"
              fill="#fffdf9"
              stroke={color}
              strokeWidth="2.6"
            />
          </g>
        ) : null}

        {hover === null ? (
          <circle
            cx={points[points.length - 1].x}
            cy={points[points.length - 1].y}
            r="4.2"
            fill={color}
            stroke="#fffdf9"
            strokeWidth="2"
          />
        ) : null}
      </svg>

      {active && hover !== null ? (
        <div
          className="pointer-events-none absolute top-1 z-10 -translate-x-1/2 rounded-2xl bg-ink px-3.5 py-2.5 text-white shadow-xl"
          style={{
            left: `${Math.min(86, Math.max(14, (points[hover].x / width) * 100))}%`,
          }}
        >
          <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-white/50">
            {active.label}
          </p>
          <p className="mt-0.5 whitespace-nowrap text-sm font-semibold tabular-nums">
            {formatValue(active.value, valueKind)}
            {unitLabel ? <span className="ml-1 text-[11px] font-normal text-white/55">{unitLabel}</span> : null}
          </p>
        </div>
      ) : null}
    </div>
  );
}
