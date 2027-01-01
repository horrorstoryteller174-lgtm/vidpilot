import { avatarsGradient, initialsFrom } from "@/lib/format";
import type { Channel } from "@/lib/types";

type AvatarChannel = Pick<Channel, "title" | "thumbnailUrl" | "id">;

const SIZE_CLASSES: Record<string, string> = {
  sm: "h-9 w-9 rounded-xl text-[11px]",
  md: "h-12 w-12 rounded-2xl text-sm",
  lg: "h-16 w-16 rounded-[20px] text-lg",
};

export default function ChannelAvatar({
  channel,
  size = "md",
}: {
  channel: AvatarChannel;
  size?: "sm" | "md" | "lg";
}) {
  const classes = SIZE_CLASSES[size] ?? SIZE_CLASSES.md;
  if (channel.thumbnailUrl) {
    return (
      <img
        src={channel.thumbnailUrl}
        alt=""
        referrerPolicy="no-referrer"
        className={`${classes} shrink-0 border border-white/20 object-cover`}
      />
    );
  }
  return (
    <span
      className={`${classes} grid shrink-0 place-items-center font-semibold tracking-[-0.02em] text-forest-deep`}
      style={{ background: avatarsGradient(channel.id || channel.title) }}
      aria-hidden="true"
    >
      {initialsFrom(channel.title)}
    </span>
  );
}
