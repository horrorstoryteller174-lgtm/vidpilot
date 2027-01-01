"use client";

import { useActionState, useState } from "react";
import { CircleAlert, CircleCheck, Lock } from "lucide-react";
import SubmitButton from "./SubmitButton";
import { saveJobMetadataAction } from "@/app/actions";
import { initialFormState } from "@/lib/form-types";
import type { Job } from "@/lib/types";

export default function JobMetadataForm({ job }: { job: Job }) {
  const [state, formAction] = useActionState(saveJobMetadataAction, initialFormState);
  const [title, setTitle] = useState(job.title);
  const [description, setDescription] = useState(job.description);
  const [tagsText, setTagsText] = useState(job.tags.join(", "));
  const locked = ["queued", "scripting", "generating", "uploading"].includes(job.status);
  const tags = tagsText
    .split(/[,\n]/)
    .map((tag) => tag.trim())
    .filter(Boolean);
  const canPushToYouTube = Boolean(job.youtubeVideoId) && job.status === "published";

  return (
    <form action={formAction} className="mt-5 space-y-4">
      <input type="hidden" name="jobId" value={job.id} />

      {locked ? (
        <div className="flex items-start gap-2 rounded-2xl bg-amber-soft px-3.5 py-3 text-xs leading-relaxed text-[#7c5614]">
          <Lock size={14} className="mt-0.5 shrink-0" />
          <span>
            Metadata unlocks when the render finishes. The worker uploads the title,
            description and tags shown here.
          </span>
        </div>
      ) : null}

      <div>
        <div className="flex items-center justify-between gap-3">
          <label className="field-label" htmlFor={`job-title-${job.id}`}>
            Title
          </label>
          <span
            className={`text-[11px] tabular-nums ${
              title.length > 70 ? "text-danger" : "text-muted"
            }`}
          >
            {title.length}/100 · {title.length <= 70 ? "fits mobile" : "may truncate"}
          </span>
        </div>
        <input
          id={`job-title-${job.id}`}
          name="title"
          className="input"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={100}
          disabled={locked}
          required
        />
      </div>

      <div>
        <div className="flex items-center justify-between gap-3">
          <label className="field-label" htmlFor={`job-description-${job.id}`}>
            Description
          </label>
          <span className="text-[11px] tabular-nums text-muted">
            {description.length}/5,000
          </span>
        </div>
        <textarea
          id={`job-description-${job.id}`}
          name="description"
          className="textarea min-h-[260px] text-[13px] leading-relaxed"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          maxLength={5000}
          disabled={locked}
        />
        <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
          Chapters use lines like <code className="font-mono text-[10px]">00:08 Scene name</code>.
        </p>
      </div>

      <div>
        <div className="flex items-center justify-between gap-3">
          <label className="field-label" htmlFor={`job-tags-${job.id}`}>
            Tags
          </label>
          <span className="text-[11px] text-muted">{tags.length} tags</span>
        </div>
        <textarea
          id={`job-tags-${job.id}`}
          name="tagsText"
          className="textarea min-h-[78px]"
          value={tagsText}
          onChange={(event) => setTagsText(event.target.value)}
          disabled={locked}
          placeholder="deep focus, focus tips, visual explainer"
        />
        <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
          Separate tags with commas. YouTube keeps the total under 500 characters.
        </p>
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

      <SubmitButton
        className="btn btn-primary w-full"
        pendingLabel={canPushToYouTube ? "Saving to YouTube…" : "Saving metadata…"}
        disabled={locked}
      >
        {canPushToYouTube ? "Save & push to YouTube" : "Save metadata"}
      </SubmitButton>
    </form>
  );
}
