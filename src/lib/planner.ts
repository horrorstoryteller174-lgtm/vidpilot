import type {
  Chapter,
  JobMetadata,
  Scene,
  SeoCheck,
  VideoFormat,
  VideoPlan,
} from "./types";
import { formatDuration } from "./schedule";

interface PlanInput {
  channelTitle: string;
  niche: string;
  audience: string;
  tone: string;
  focusKeyword: string;
  videoFormat: VideoFormat;
  recentTitles?: string[];
  topicOverride?: string;
  seed?: number;
}

const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "your",
  "about",
  "into",
  "have",
  "more",
  "people",
  "curious",
  "minds",
  "videos",
  "video",
  "channel",
  "content",
  "backed",
  "minds",
  "their",
  "they",
  "what",
  "when",
  "how",
  "why",
]);

const TITLE_TEMPLATES: Record<VideoFormat, string[]> = {
  long: [
    "The Quiet Science Behind {subject}",
    "Why {subject} Feels Hard — and How to Make It Easier",
    "{subject}: 3 Ideas That Actually Stick",
    "What Nobody Tells You About {subject}",
    "How to Make {subject} Feel Effortless",
    "A Calmer Way to Think About {subject}",
  ],
  short: [
    "{subject} in 15 Seconds",
    "Try This {subject} Shift Today",
    "The Fastest Way to Understand {subject}",
    "Stop Overcomplicating {subject}",
    "{subject}: One Idea to Remember",
    "One Small Shift for Better {subject}",
  ],
};

const STYLE_PREFIX: Record<string, string> = {
  "Cinematic explainer":
    "Cinematic editorial film still, rich color grade and gentle contrast",
  "Calm documentary":
    "Observational documentary shot, tactile and lifelike, natural color",
  "Energetic and bold":
    "Bold high-contrast commercial shot, dynamic composition, punchy color",
  "Warm storytelling":
    "Warm intimate film scene, soft golden light, gentle grain",
  "Clean and minimal":
    "Minimal editorial shot, generous negative space, precise composition",
};

function titleCase(value: string): string {
  return value
    .split(/\s+/)
    .filter(Boolean)
    .map((word, index) => {
      if (/^[A-Z0-9-]{2,}$/.test(word)) return word;
      const lower = word.toLowerCase();
      if (index > 0 && ["a", "an", "and", "as", "at", "but", "by", "for", "in", "of", "on", "or", "the", "to", "with"].includes(lower)) {
        return lower;
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

function lowerFirst(value: string): string {
  return value.length > 0 ? value.charAt(0).toLowerCase() + value.slice(1) : value;
}

function trimTitle(value: string, max = 70): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${cut.slice(0, lastSpace > 30 ? lastSpace : max - 1).trim()}…`;
}

export function deriveSubject(niche: string, focusKeyword: string): string {
  const focus = focusKeyword.trim();
  if (focus) return titleCase(focus).slice(0, 48);

  const candidate = niche
    .split(/[.,|!?\n]/)[0]
    .replace(/^\s*(a|the)\s+(channel|show|page)\s+(about|on|for)\s+/i, "")
    .replace(/\b(videos?|content|stories)\s+(about|on|for)\s+/i, "")
    .replace(/\s+for\s+.*$/i, "")
    .replace(/\s+that\s+.*$/i, "")
    .replace(/^(science-backed|beginner|simple|easy|daily|weekly|practical|honest|calm|quick|deep)\s+/i, "")
    .trim();
  const words = candidate.split(/\s+/).filter(Boolean).slice(0, 5);
  return titleCase(words.join(" ") || "Curious Ideas");
}

function hashSeed(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

function uniqueTags(values: string[]): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const raw of values) {
    const tag = raw.replace(/[#"<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 42);
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
    if (tags.length >= 12) break;
  }
  return tags;
}

function hashtagFrom(value: string): string {
  const cleaned = value
    .replace(/[^a-zA-Z0-9 ]/g, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("");
  return `#${cleaned || "Explainer"}`;
}

export interface SeoInput {
  title: string;
  description: string;
  tags: string[];
  hashtags: string[];
  chapters: Chapter[];
  format: VideoFormat;
  keyword: string;
}

export function evaluateSeo(input: SeoInput): { score: number; checks: SeoCheck[] } {
  const keyword = input.keyword.toLowerCase().trim();
  const keywordWords = keyword.split(/\s+/).filter((word) => word.length > 2);
  const titleLower = input.title.toLowerCase();
  const descLower = input.description.toLowerCase();
  const first150 = descLower.slice(0, 150);
  const keywordIn = (text: string) =>
    keyword.length > 0 &&
    (text.includes(keyword) || keywordWords.some((word) => text.includes(word)));

  const checks: SeoCheck[] = [
    {
      label: "Focus keyword appears in the title",
      pass: keywordIn(titleLower),
      points: 25,
    },
    {
      label: "Title is short enough to read on mobile (≤ 70 characters)",
      pass: input.title.length > 0 && input.title.length <= 70,
      points: 15,
    },
    {
      label: "Focus keyword appears in the first 150 characters",
      pass: keywordIn(first150),
      points: 20,
    },
    {
      label: "Description has enough context (300+ characters)",
      pass: input.description.length >= 300,
      points: 15,
    },
    {
      label: "Eight or more relevant tags are attached",
      pass: input.tags.length >= 8,
      points: 10,
    },
    {
      label:
        input.format === "short"
          ? "Shorts hashtag is present"
          : "Chapters help viewers jump to the right part",
      pass:
        input.format === "short"
          ? input.hashtags.some((tag) => tag.toLowerCase() === "#shorts")
          : input.chapters.length >= 2,
      points: 10,
    },
    {
      label: "Two to four focused hashtags are attached",
      pass: input.hashtags.length >= 2 && input.hashtags.length <= 4,
      points: 5,
    },
  ];

  return {
    score: checks.reduce((sum, check) => sum + (check.pass ? check.points : 0), 0),
    checks,
  };
}

function buildScenes(
  subjectLower: string,
  tone: string,
  format: VideoFormat,
): Scene[] {
  const style = STYLE_PREFIX[tone] ?? STYLE_PREFIX["Cinematic explainer"];
  const aspect = format === "short" ? "Vertical 9:16" : "Widescreen 16:9";
  const suffix =
    "No on-screen text, no captions, no logos. Natural light, subtle film grain, smooth motion.";

  const longScenes = [
    {
      title: "The hidden friction",
      narration: `There is a reason ${subjectLower} feels harder than it should. It is not a character flaw — it is friction.`,
      visualPrompt: `${style}. ${aspect} frame. A person pauses at a sunlit window, one hand resting on a closed notebook, the room quiet and still — a visual metaphor for starting ${subjectLower}. Slow push-in from behind, then the first small action. Ambient sound: soft room tone and distant birdsong. ${suffix}`,
      duration: 8,
    },
    {
      title: "What is really happening",
      narration: `When the first step is too big, the brain reads it as a threat and looks for an exit. Shrink the step and the resistance drops.`,
      visualPrompt: `${style}. ${aspect} frame. A desk is gradually clarified: papers slide into a single tidy stack, a glass of water settles, morning light moves across the wall. Locked-off wide shot with gentle time-lapse feeling, showing ${subjectLower} becoming simpler. Ambient sound: quiet page turns and a clock ticking softly. ${suffix}`,
      duration: 8,
    },
    {
      title: "The small shift",
      narration: `Make the first move almost laughably small. One page. One breath. One minute. Consistency grows from there.`,
      visualPrompt: `${style}. ${aspect} frame. Macro close-up of a hand placing one smooth stone onto a balanced stack, then adding a second stone. Morning light grows warmer as the stack steadies — steady progress with ${subjectLower}. Slow orbit, shallow depth of field. Ambient sound: a single soft click as each stone lands. ${suffix}`,
      duration: 8,
    },
    {
      title: "Make it stick",
      narration: `Keep the same cue, the same place, the same tiny reward. That is how ${subjectLower} stops being a task and becomes part of your day.`,
      visualPrompt: `${style}. ${aspect} frame. A wide shot of a person walking away from a tidy desk toward an open window, shoulders relaxed, city waking outside. Camera slowly pulls back and rises, ending on a calm, expansive view that feels like ${subjectLower}. Ambient sound: morning air and a faint, hopeful piano note. ${suffix}`,
      duration: 8,
    },
  ];

  const shortScenes = [
    {
      title: "The hook",
      narration: `If ${subjectLower} feels hard, it is probably not you.`,
      visualPrompt: `${style}. ${aspect} frame. A hand hovers over a cluttered desk, then decisively slides one object aside. Fast push-in, bold contrast, clear visual hook about ${subjectLower}. Ambient sound: one crisp whoosh. ${suffix}`,
      duration: 6,
    },
    {
      title: "The shift",
      narration: `Make the first step tiny. One minute is enough to start.`,
      visualPrompt: `${style}. ${aspect} frame. Macro shot of a single drop landing in still water, ripples expanding in slow motion, colors shifting from cool blue to warm gold — a visual metaphor for a small shift in ${subjectLower}. Centered composition. Ambient sound: one resonant water drop. ${suffix}`,
      duration: 6,
    },
    {
      title: "The payoff",
      narration: `Repeat it at the same time tomorrow. That is how it sticks.`,
      visualPrompt: `${style}. ${aspect} frame. A person steps into warm morning light and breathes out, calm and ready. Camera pulls back quickly and tilts up toward a bright sky, an energetic final beat for ${subjectLower}. Ambient sound: soft swell of uplifting music. ${suffix}`,
      duration: 6,
    },
  ];

  return (format === "short" ? shortScenes : longScenes).map((scene, index) => ({
    id: index + 1,
    ...scene,
  }));
}

function buildChapters(scenes: Scene[]): Chapter[] {
  let elapsed = 0;
  return scenes.map((scene) => {
    const chapter = {
      time: formatDuration(elapsed),
      label: scene.title,
    };
    elapsed += scene.duration;
    return chapter;
  });
}

export function buildVideoPlan(input: PlanInput): VideoPlan {
  const format = input.videoFormat;
  const subject = deriveSubject(input.niche, input.focusKeyword);
  const subjectLower = lowerFirst(subject);
  const override = input.topicOverride?.trim();
  const seed = (input.seed ?? Date.now()) + hashSeed(`${subject}|${input.niche}`);
  const recent = new Set((input.recentTitles ?? []).map((title) => title.toLowerCase()));
  const templates = TITLE_TEMPLATES[format];

  let title = "";
  if (override) {
    title = trimTitle(override.length <= 90 ? titleCase(override) : override, 70);
  } else {
    for (let i = 0; i < templates.length; i += 1) {
      const candidate = trimTitle(
        templates[(seed + i) % templates.length].replace("{subject}", subject),
      );
      if (!recent.has(candidate.toLowerCase())) {
        title = candidate;
        break;
      }
    }
    if (!title) {
      title = trimTitle(
        `${templates[seed % templates.length].replace("{subject}", subject)} (${new Date().getFullYear()})`,
      );
    }
  }

  const alternateTitles = templates
    .map((template) => trimTitle(template.replace("{subject}", subject)))
    .filter((candidate) => candidate !== title)
    .slice(0, 3);

  const hook =
    format === "short"
      ? `Here is one small shift that makes ${subjectLower} easier today.`
      : `There is a reason ${subjectLower} feels harder than it should. It is not willpower — it is design.`;

  const scenes = buildScenes(subjectLower, input.tone, format);
  const chapters = format === "long" ? buildChapters(scenes) : [];

  const hashtags = [
    hashtagFrom(subject),
    hashtagFrom(input.niche.split(/\s+/).filter((word) => !STOP_WORDS.has(word.toLowerCase())).slice(0, 2).join(" ") || "Ideas"),
    format === "short" ? "#Shorts" : "#Explainer",
  ].filter((tag, index, all) => all.indexOf(tag) === index);
  if (hashtags.length < 2) hashtags.push("#Learning");

  const bulletLines = scenes
    .map((scene) => `• ${scene.title} — ${scene.narration}`)
    .join("\n");

  const chapterLines = chapters
    .map((chapter) => `${chapter.time} ${chapter.label}`)
    .join("\n");

  const description = [
    `${hook} In this ${format === "short" ? "Short" : "visual explainer"}, we unpack ${subjectLower} with ${scenes.length} simple ideas you can use today.`,
    "",
    "What you will take away:",
    bulletLines,
    "",
    ...(chapters.length > 0 ? ["Chapters", chapterLines, ""] : []),
    format === "short"
      ? "Follow for one clear idea every week."
      : `Subscribe for a new visual explainer every week. If this made ${subjectLower} feel a little lighter, send it to someone who needs it.`,
    "",
    hashtags.join(" "),
  ].join("\n");

  const nicheWords = input.niche
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 3 && !STOP_WORDS.has(word));

  const tags = uniqueTags([
    subjectLower,
    `${subjectLower} explained`,
    `${subjectLower} tips`,
    `how to ${subjectLower}`,
    ...nicheWords.slice(0, 4),
    "visual explainer",
    format === "short" ? "shorts" : "video essay",
    format === "short" ? "youtube shorts" : "self improvement",
    input.tone.toLowerCase(),
  ]);

  const seo = evaluateSeo({
    title,
    description,
    tags,
    hashtags,
    chapters,
    format,
    keyword: subjectLower,
  });

  return {
    title,
    alternateTitles,
    hook,
    description,
    tags,
    hashtags,
    scenes,
    chapters,
    thumbnailText: subject.length <= 26 ? subject.toUpperCase() : subject.toUpperCase().slice(0, 25).trim(),
    seo: { ...seo, keyword: subjectLower },
  };
}

export interface UploadPlanInput {
  channelTitle: string;
  niche: string;
  audience: string;
  tone: string;
  focusKeyword: string;
  videoFormat: VideoFormat;
  topic: string;
  durationSeconds: number;
  seed?: number;
}

function cleanUploadTopic(value: string): string {
  return value
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/[_]+/g, " ")
    .replace(/\s+-\s+/g, " ")
    .replace(/\b(2160p|1440p|1080p|720p|480p|4k|60fps|30fps|hdr)\b/gi, " ")
    .replace(/\b(screen[ -]?recording|screen[ -]?record|recording|vidpilot)\b/gi, " ")
    .replace(/\b\d{4}[-_]?\d{2}[-_]?\d{2}\b/g, " ")
    .replace(/\b\d{1,2}[-_:]\d{2}[-_:]\d{2}\b/g, " ")
    .replace(/\bvideo\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Builds a metadata package for a screen recording that VidPilot edits itself. */
export function buildUploadPlan(input: UploadPlanInput): VideoPlan {
  const format = input.videoFormat;
  const rawTopic = input.topic.trim();
  const cleaned = cleanUploadTopic(rawTopic);
  const rawSubject = titleCase(
    (cleaned || deriveSubject(input.niche, input.focusKeyword)).slice(0, 52),
  );
  const gaming = /game|gaming|gameplay|stickman|o['’‘]yin|play/i.test(
    `${rawTopic} ${input.niche}`,
  );
  const subject =
    (gaming ? rawSubject.replace(/\s+(gameplay|game|gaming)$/i, "").trim() : rawSubject) ||
    rawSubject;
  const subjectLower = subject.toLowerCase();
  const seed = (input.seed ?? Date.now()) + hashSeed(subject);

  const uploadTemplates = gaming
    ? [
        "You Won't Believe This {subject} Gameplay",
        "{subject} — Best Moments You Missed",
        "This {subject} Play Is Insane",
        "{subject} Gameplay — Watch Till The End",
      ]
    : [
        "You Need To See This {subject}",
        "{subject} — The Part Nobody Talks About",
        "This {subject} Moment Is Wild",
        "{subject} — Watch Before It's Gone",
      ];

  let title: string;
  if (cleaned.length >= 8) {
    let base = titleCase(cleaned);
    if (gaming && !/gameplay|game|gaming/i.test(base)) {
      base = `${base} — Gameplay`;
    }
    title = trimTitle(base, 70);
  } else {
    title = trimTitle(
      uploadTemplates[seed % uploadTemplates.length].replace("{subject}", subject),
      70,
    );
  }

  const alternateTitles = uploadTemplates
    .map((template) => trimTitle(template.replace("{subject}", subject)))
    .filter((candidate) => candidate !== title)
    .slice(0, 3);

  const hook = gaming
    ? `${subject} gameplay is here — watch the best moments in one video.`
    : `${subject} is here — watch it in one video.`;

  const chapters: Chapter[] = [];
  if (format === "long" && input.durationSeconds >= 60) {
    const count = Math.min(6, Math.max(2, Math.round(input.durationSeconds / 75)));
    const step = input.durationSeconds / count;
    for (let i = 0; i < count; i += 1) {
      chapters.push({ time: formatDuration(i * step), label: `Part ${i + 1}` });
    }
  }

  const hashtagList: string[] = [];
  const addHashtag = (value: string) => {
    if (!value || hashtagList.length >= 4) return;
    if (hashtagList.some((item) => item.toLowerCase() === value.toLowerCase())) return;
    hashtagList.push(value);
  };
  addHashtag(hashtagFrom(subject));
  if (gaming) {
    addHashtag("#Gaming");
    addHashtag("#Gameplay");
  } else {
    addHashtag(hashtagFrom(input.niche || "Highlights"));
  }
  if (format === "short") addHashtag("#Shorts");
  for (const fallback of ["#Video", "#Highlights", "#YouTube"]) {
    if (hashtagList.length >= 2) break;
    addHashtag(fallback);
  }

  const lines = [
    `${hook} This ${format === "short" ? "Short" : "video"} brings ${subjectLower}${gaming ? " gameplay" : ""} into one clean cut with the slow parts removed.`,
    "",
    input.niche.trim() ? `Channel focus: ${input.niche.trim()}` : "",
    input.audience.trim() ? `Made for: ${input.audience.trim()}` : "",
    input.focusKeyword.trim() ? `Topic: ${input.focusKeyword.trim()}` : "",
    chapters.length > 0 ? "Chapters" : "",
    ...chapters.map((chapter) => `${chapter.time} ${chapter.label}`),
    "",
    `Watch ${subjectLower}${gaming ? " gameplay" : ""} and tell us in the comments which moment was your favorite.`,
    `Subscribe to ${input.channelTitle} for more ${input.niche.trim() || subjectLower} videos.`,
    "",
    hashtagList.join(" "),
  ];
  let description = lines
    .filter((line, index, all) => !(line === "" && all[index - 1] === ""))
    .join("\n");
  if (description.length < 320) {
    description = `${description}\n\nIf you enjoyed this video, like it and share it with a friend who also enjoys ${subjectLower}.`;
  }

  const subjectWords = subjectLower.split(/\s+/).filter((word) => word.length > 2);
  const nicheWords = input.niche
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 3 && !STOP_WORDS.has(word));
  const tags = uniqueTags([
    subjectLower,
    gaming ? `${subjectLower} gameplay` : `${subjectLower} video`,
    `${subjectLower} highlights`,
    ...(gaming
      ? [`${subjectLower} game`, "gameplay", "gaming", "gaming channel", "funny gameplay moments"]
      : ["highlights", "best moments", "full video"]),
    ...subjectWords.slice(0, 2),
    ...nicheWords.slice(0, 4),
    input.focusKeyword.trim(),
    input.channelTitle,
    format === "short" ? "shorts" : "youtube video",
  ]);

  const seo = evaluateSeo({
    title,
    description,
    tags,
    hashtags: hashtagList,
    chapters,
    format,
    keyword: subjectLower,
  });

  return {
    title,
    alternateTitles,
    hook,
    description,
    tags,
    hashtags: hashtagList,
    scenes: [],
    chapters,
    thumbnailText:
      subject.length <= 26
        ? subject.toUpperCase()
        : subject.toUpperCase().slice(0, 25).trim(),
    seo: { ...seo, keyword: subjectLower },
  };
}

export function metadataFromPlan(plan: VideoPlan): JobMetadata {
  return {
    hook: plan.hook,
    alternateTitles: plan.alternateTitles,
    hashtags: plan.hashtags,
    chapters: plan.chapters,
    thumbnailText: plan.thumbnailText,
    seo: plan.seo,
  };
}

