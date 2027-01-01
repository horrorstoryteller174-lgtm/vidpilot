import { Play } from "lucide-react";
import { gradientFor } from "@/lib/format";

export default function VideoThumb({
  title,
  imageUrl,
  seed,
  format = "long",
  className = "aspect-video w-full rounded-2xl",
  label = "VidPilot original",
  compact = false,
}: {
  title: string;
  imageUrl?: string | null;
  seed?: string;
  format?: "long" | "short";
  className?: string;
  label?: string;
  compact?: boolean;
}) {
  if (imageUrl) {
    return (
      <div className={`relative overflow-hidden bg-forest-deep ${className}`}>
        <img
          src={imageUrl}
          alt=""
          className="h-full w-full object-cover"
          loading="lazy"
        />
        <span className="absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-transparent" />
      </div>
    );
  }

  const gradient = gradientFor(seed || title);
  return (
    <div className={`relative overflow-hidden bg-forest-deep ${className}`} aria-label={title}>
      <div className="absolute inset-0" style={{ background: gradient }} />
      <div
        className="absolute -right-6 -top-9 h-[62%] w-[38%] rounded-full border-[14px] border-white/15"
        aria-hidden="true"
      />
      <div
        className="absolute -bottom-10 left-[24%] h-[52%] w-[28%] rounded-full bg-black/15 blur-[1px]"
        aria-hidden="true"
      />
      <div
        className="absolute right-[14%] top-[30%] h-2.5 w-2.5 rounded-full bg-white/45"
        aria-hidden="true"
      />
      <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/5 to-black/5" />
      {!compact ? (
        <>
          <span className="absolute left-3.5 top-3 flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-[0.16em] text-white/70">
            <span className="h-1 w-1 rounded-full bg-white/70" aria-hidden="true" />
            {label}
          </span>
          <p className="absolute bottom-3.5 left-3.5 right-11 line-clamp-3 font-display text-[clamp(0.9rem,1.8vw,1.25rem)] font-medium leading-[1.06] tracking-[-0.02em] text-white">
            {title}
          </p>
        </>
      ) : null}
      <span
        className="absolute bottom-3 right-3 grid h-8 w-8 place-items-center rounded-full bg-white text-ink shadow-lg"
        aria-hidden="true"
      >
        <Play size={12} fill="currentColor" className="ml-0.5" />
      </span>
      {format === "short" ? (
        <span className="absolute right-3 top-3 rounded-full bg-black/45 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.12em] text-white backdrop-blur">
          9:16
        </span>
      ) : null}
    </div>
  );
}
