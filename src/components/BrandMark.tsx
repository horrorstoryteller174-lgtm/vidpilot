export default function BrandMark({ size = 38 }: { size?: number }) {
  return (
    <span
      className="relative inline-grid shrink-0 place-items-center rounded-[13px] bg-lime text-forest-deep shadow-[0_8px_20px_-10px_rgba(201,243,108,0.9)]"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg width={size * 0.48} height={size * 0.48} viewBox="0 0 24 24" fill="none">
        <path d="M7 5.5v13l11-6.5-11-6.5Z" fill="currentColor" />
        <circle cx="18.5" cy="5.5" r="2" fill="currentColor" opacity="0.55" />
      </svg>
    </span>
  );
}
