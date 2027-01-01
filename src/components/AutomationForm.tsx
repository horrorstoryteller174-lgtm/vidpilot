"use client";

import { useActionState, useState } from "react";
import { CircleAlert, CircleCheck, Info } from "lucide-react";
import SubmitButton from "./SubmitButton";
import { saveAutomationAction } from "@/app/actions";
import { initialFormState } from "@/lib/form-types";
import {
  DAY_ORDER,
  DAY_SHORT,
  TIMEZONES,
  formatDays,
  formatRunDateTime,
  relativeTime,
} from "@/lib/schedule";
import {
  FORMAT_LABELS,
  TONES,
  YOUTUBE_CATEGORIES,
} from "@/lib/settings";
import type { Automation } from "@/lib/types";

export default function AutomationForm({
  channelId,
  automation,
}: {
  channelId: string;
  automation: Automation;
}) {
  const [state, formAction] = useActionState(saveAutomationAction, initialFormState);
  const [enabled, setEnabled] = useState(automation.enabled);
  const [publishDays, setPublishDays] = useState<number[]>(automation.publishDays);
  const [publishTimes, setPublishTimes] = useState<string[]>(
    automation.publishTimes.length > 0
      ? automation.publishTimes
      : [automation.publishTime],
  );
  const zoneOptions = TIMEZONES.includes(automation.timezone)
    ? TIMEZONES
    : [automation.timezone, ...TIMEZONES];

  const toggleDay = (day: number) => {
    setPublishDays((current) =>
      current.includes(day) ? current.filter((item) => item !== day) : [...current, day],
    );
  };

  const nextTimeAfter = (time: string): string => {
    const [hourText, minuteText] = time.split(":");
    const hour = Number(hourText);
    const minute = Number(minuteText);
    const nextHour = ((Number.isFinite(hour) ? hour : 17) + 3) % 24;
    const safeMinute = Number.isFinite(minute) ? minute : 0;
    return `${String(nextHour).padStart(2, "0")}:${String(safeMinute).padStart(2, "0")}`;
  };

  const setUploadCount = (count: number) => {
    setPublishTimes((current) => {
      if (count <= current.length) return current.slice(0, Math.max(1, count));
      const next = [...current];
      while (next.length < count) {
        next.push(nextTimeAfter(next[next.length - 1] || "17:00"));
      }
      return next;
    });
  };

  const updateTime = (index: number, value: string) => {
    setPublishTimes((current) =>
      current.map((time, itemIndex) => (itemIndex === index ? value : time)),
    );
  };

  return (
    <section className="card p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="eyebrow">Autopilot settings</p>
          <h2 className="display mt-1.5 text-[1.9rem]">Set it once.</h2>
          <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
            These rules shape every idea, render and upload.
          </p>
        </div>
        <span className={`chip ${enabled ? "chip-lime" : "chip-gray"}`}>
          {enabled ? "On" : "Paused"}
        </span>
      </div>

      <form action={formAction} className="mt-5 space-y-4" noValidate>
        <input type="hidden" name="channelId" value={channelId} />
        {publishDays.map((day) => (
          <input key={day} type="hidden" name="publishDays" value={day} />
        ))}

        <div className="flex items-center justify-between gap-4 rounded-2xl border border-line bg-[#f8f6f0] px-4 py-3.5">
          <div>
            <p className="text-sm font-semibold">Autopilot</p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
              {enabled
                ? "Publishes on the schedule below without asking."
                : "Paused. Nothing is queued automatically."}
            </p>
          </div>
          <label className="relative inline-flex shrink-0 cursor-pointer items-center">
            <input
              type="checkbox"
              name="enabled"
              checked={enabled}
              onChange={(event) => setEnabled(event.target.checked)}
              className="peer sr-only"
            />
            <span className="h-7 w-12 rounded-full bg-line-strong transition-colors peer-checked:bg-forest peer-focus-visible:ring-3 peer-focus-visible:ring-lime" />
            <span className="absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-5" />
            <span className="sr-only">Enable autopilot</span>
          </label>
        </div>

        <div>
          <label className="field-label" htmlFor="automation-niche">
            Channel niche
          </label>
          <input
            id="automation-niche"
            name="niche"
            className="input"
            defaultValue={automation.niche}
            placeholder="Science-backed habits for calmer days"
            required
          />
        </div>

        <div>
          <label className="field-label" htmlFor="automation-focus">
            Focus keyword <span className="normal-case tracking-normal text-muted/70">(optional)</span>
          </label>
          <input
            id="automation-focus"
            name="focusKeyword"
            className="input"
            defaultValue={automation.focusKeyword}
            placeholder="deep focus"
          />
          <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
            The coach and topic planner steer new videos toward this phrase.
          </p>
        </div>

        <div>
          <label className="field-label" htmlFor="automation-audience">
            Audience <span className="normal-case tracking-normal text-muted/70">(optional)</span>
          </label>
          <input
            id="automation-audience"
            name="audience"
            className="input"
            defaultValue={automation.audience}
            placeholder="Curious adults 25–44"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="field-label" htmlFor="automation-format">
              Video format
            </label>
            <select
              id="automation-format"
              name="videoFormat"
              className="select"
              defaultValue={automation.videoFormat}
            >
              {Object.entries(FORMAT_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="field-label" htmlFor="automation-tone">
              Visual tone
            </label>
            <select
              id="automation-tone"
              name="tone"
              className="select text-[13px]"
              defaultValue={automation.tone}
            >
              {TONES.map((tone) => (
                <option key={tone} value={tone}>
                  {tone}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <span className="field-label">Publishing days</span>
          <div className="flex flex-wrap gap-1.5">
            {DAY_ORDER.map((day) => {
              const selected = publishDays.includes(day);
              return (
                <button
                  key={day}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => toggleDay(day)}
                  className={`h-9 min-w-11 rounded-xl px-2.5 text-xs font-semibold transition-all ${
                    selected
                      ? "bg-forest text-white shadow-[0_8px_16px_-10px_rgba(24,62,46,0.9)]"
                      : "border border-line-strong bg-[#fcfbf7] text-ink-soft hover:border-forest/50 hover:text-ink"
                  }`}
                >
                  {DAY_SHORT[day]}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[11px] text-muted">
            {publishDays.length === 0
              ? "Pick at least one day."
              : `${publishDays.length * publishTimes.length} upload${
                  publishDays.length * publishTimes.length === 1 ? "" : "s"
                } per week · ${formatDays(publishDays)}`}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="field-label" htmlFor="automation-upload-count">
              Uploads per day
            </label>
            <select
              id="automation-upload-count"
              className="select"
              value={publishTimes.length}
              onChange={(event) => setUploadCount(Number(event.target.value))}
            >
              {[1, 2, 3, 4, 5, 6].map((count) => (
                <option key={count} value={count}>
                  {count} upload{count === 1 ? "" : "s"} per day
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="field-label" htmlFor="automation-timezone">
              Timezone
            </label>
            <select
              id="automation-timezone"
              name="timezone"
              className="select"
              defaultValue={automation.timezone}
            >
              {zoneOptions.map((zone) => (
                <option key={zone} value={zone}>
                  {zone.replace(/_/g, " ")}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <span className="field-label">
            {publishTimes.length === 1 ? "Upload time" : "Upload times"}
          </span>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {publishTimes.map((time, index) => (
              <div key={index}>
                <label className="sr-only" htmlFor={`automation-time-${index}`}>
                  Upload time {index + 1}
                </label>
                <input
                  id={`automation-time-${index}`}
                  name="publishTimes"
                  type="time"
                  className="input"
                  value={time}
                  onChange={(event) => updateTime(index, event.target.value)}
                  required
                />
              </div>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
            VidPilot uploads at each time on every selected day, in your timezone.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="field-label" htmlFor="automation-privacy">
              Privacy at upload
            </label>
            <select
              id="automation-privacy"
              name="privacyStatus"
              className="select"
              defaultValue={automation.privacyStatus}
            >
              <option value="public">Public</option>
              <option value="unlisted">Unlisted</option>
              <option value="private">Private</option>
            </select>
          </div>
          <div>
            <label className="field-label" htmlFor="automation-category">
              YouTube category
            </label>
            <select
              id="automation-category"
              name="categoryId"
              className="select"
              defaultValue={automation.categoryId}
            >
              {YOUTUBE_CATEGORIES.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-2.5 rounded-2xl border border-line bg-[#f8f6f0] px-4 py-3.5">
          <label className="flex cursor-pointer items-start gap-2.5 text-xs">
            <input
              type="checkbox"
              name="notifySubscribers"
              defaultChecked={automation.notifySubscribers}
              className="mt-0.5 h-4 w-4 shrink-0"
            />
            <span>
              <span className="block font-medium text-ink">Notify subscribers</span>
              <span className="mt-0.5 block text-[11px] leading-relaxed text-muted">
                Tell subscribers when a new video goes live.
              </span>
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-2.5 text-xs">
            <input
              type="checkbox"
              name="madeForKids"
              defaultChecked={automation.madeForKids}
              className="mt-0.5 h-4 w-4 shrink-0"
            />
            <span>
              <span className="block font-medium text-ink">Made for kids</span>
              <span className="mt-0.5 block text-[11px] leading-relaxed text-muted">
                Set YouTube&apos;s child-directed audience declaration.
              </span>
            </span>
          </label>
        </div>

        {state.message ? (
          <div
            className={`flex items-start gap-2 rounded-2xl px-3.5 py-3 text-xs leading-relaxed ${
              state.ok
                ? "bg-[#eef8e2] text-[#245432]"
                : "bg-danger-soft text-[#913928]"
            }`}
            role={state.ok ? "status" : "alert"}
          >
            {state.ok ? (
              <CircleCheck size={15} className="mt-0.5 shrink-0" />
            ) : (
              <CircleAlert size={15} className="mt-0.5 shrink-0" />
            )}
            <span>{state.message}</span>
          </div>
        ) : null}

        <SubmitButton className="btn btn-primary w-full" pendingLabel="Saving automation…">
          Save automation
        </SubmitButton>

        <div className="flex items-start gap-2 text-[11px] leading-relaxed text-muted">
          <Info size={13} className="mt-0.5 shrink-0" />
          <span>
            {automation.nextRunAt
              ? `Next scheduled run: ${formatRunDateTime(automation.nextRunAt, automation.timezone)} (${relativeTime(automation.nextRunAt)}). The worker runs on the server, so uploads continue when your computer or phone is off.`
              : "Next run is set when autopilot is on and at least one day is selected. The worker runs on the server, so no browser needs to stay open."}
          </span>
        </div>
      </form>
    </section>
  );
}
