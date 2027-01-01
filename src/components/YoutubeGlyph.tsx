export default function YoutubeGlyph({
  size = 18,
  className = "",
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect x="1.6" y="4.8" width="20.8" height="14.4" rx="4.4" fill="currentColor" />
      <path d="M10 8.9v6.2l5.4-3.1L10 8.9Z" fill="#FFFDF8" />
    </svg>
  );
}
