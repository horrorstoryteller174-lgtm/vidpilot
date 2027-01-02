"use server";

import { rm } from "node:fs/promises";
import path from "node:path";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import { getMediaDir } from "@/lib/crypto";
import {
  addJobEvent,
  getJob,
  isActiveJob,
} from "@/lib/data";
import { requeueJob, updateJob } from "@/lib/pipeline";
import { evaluateSeo } from "@/lib/planner";
import type { FormState } from "@/lib/form-types";
import type { Chapter, JobMetadata } from "@/lib/types";

function text(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function revalidateWorkspace(): void {
  revalidatePath("/", "layout");
}

function parseChapters(description: string): Chapter[] {
  const chapters: Chapter[] = [];
  for (const line of description.split(/\r?\n/)) {
    const match = /^(\d{1,2}:\d{2})\s+(.+)$/.exec(line.trim());
    if (match) chapters.push({ time: match[1], label: match[2].trim() });
  }
  return chapters;
}

export async function saveJobMetadataAction(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const jobId = text(formData, "jobId");
  const job = getJob(jobId);
  if (!job) return { ok: false, message: "Job not found.", ts: Date.now() };
  if (isActiveJob(job.status)) {
    return {
      ok: false,
      message: "Wait for the edit to finish before changing the title and tags.",
      ts: Date.now(),
    };
  }

  const title = text(formData, "title");
  const description = text(formData, "description");
  const tags = formData
    .getAll("tagsText")
    .flatMap((value) => (typeof value === "string" ? value.split(/[,\n]/) : []))
    .map((value) => value.trim())
    .filter(Boolean)
    .slice(0, 20);

  if (title.length < 3) {
    return { ok: false, message: "Title must be at least 3 characters.", ts: Date.now() };
  }
  if (title.length > 100) {
    return { ok: false, message: "YouTube titles can be at most 100 characters.", ts: Date.now() };
  }
  if (description.length > 5000) {
    return {
      ok: false,
      message: "YouTube descriptions can be at most 5,000 characters.",
      ts: Date.now(),
    };
  }
  if (tags.length === 0) {
    return { ok: false, message: "Add at least one tag.", ts: Date.now() };
  }

  const hashtags = Array.from(
    new Set(description.match(/#[A-Za-z0-9_]+/g) ?? job.metadata.hashtags),
  ).slice(0, 6);
  const chapters = job.format === "long" ? parseChapters(description) : [];
  const keyword = job.metadata.seo.keyword || job.topic || job.title.toLowerCase();
  const seo = evaluateSeo({
    title,
    description,
    tags,
    hashtags,
    chapters,
    format: job.format,
    keyword,
  });
  const metadata: JobMetadata = {
    ...job.metadata,
    hashtags,
    chapters,
    seo: { ...seo, keyword },
  };

  updateJob(job.id, { title, description, tags, metadata });
  addJobEvent(
    job.id,
    "seo",
    `Title, description and tags saved · ${tags.length} tags`,
    "info",
  );
  revalidateWorkspace();
  return {
    ok: true,
    message: "Saved. Copy these texts when you upload the video to YouTube.",
    ts: Date.now(),
  };
}

export async function retryJobAction(formData: FormData): Promise<void> {
  const jobId = text(formData, "jobId");
  const job = getJob(jobId);
  if (!job) redirect("/?error=Job not found.");
  if (isActiveJob(job.status)) redirect(`/pipeline/${jobId}?error=${encodeURIComponent("This edit is still running.")}`);
  try {
    requeueJob(job.id);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not retry the edit.";
    redirect(`/pipeline/${jobId}?error=${encodeURIComponent(message.slice(0, 160))}`);
  }
  revalidateWorkspace();
  redirect(`/pipeline/${jobId}?notice=retry`);
}

export async function deleteJobAction(formData: FormData): Promise<void> {
  const jobId = text(formData, "jobId");
  const job = getJob(jobId);
  if (!job) redirect("/?error=Job not found.");
  if (isActiveJob(job.status)) {
    redirect(`/pipeline/${jobId}?error=${encodeURIComponent("A running edit cannot be deleted.")}`);
  }
  getDb().prepare("DELETE FROM jobs WHERE id = ?").run(job.id);
  try {
    await rm(path.join(getMediaDir(), job.id), { recursive: true, force: true });
  } catch {
    // Render files are disposable; the database record is already gone.
  }
  if (job.sourcePath) {
    try {
      const stillUsed = getDb()
        .prepare("SELECT COUNT(*) AS count FROM jobs WHERE source_path = ?")
        .get(job.sourcePath) as { count: number } | undefined;
      if (!stillUsed || stillUsed.count === 0) {
        const mediaRoot = path.resolve(getMediaDir());
        const sourceFile = path.resolve(mediaRoot, job.sourcePath);
        if (sourceFile.startsWith(mediaRoot + path.sep)) {
          await rm(sourceFile, { force: true });
        }
      }
    } catch {
      // Source cleanup is best effort.
    }
  }
  revalidateWorkspace();
  redirect("/?notice=deleted");
}
