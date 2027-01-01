import { statusMeta } from "@/lib/format";

export default function StatusChip({ status }: { status: string }) {
  const meta = statusMeta(status);
  const active = ["queued", "scripting", "generating", "uploading"].includes(status);
  return (
    <span className={meta.className}>
      <span
        className={`h-1.5 w-1.5 rounded-full ${active ? "pulse-soft" : ""}`}
        style={{ backgroundColor: meta.dot }}
        aria-hidden="true"
      />
      {meta.label}
    </span>
  );
}
