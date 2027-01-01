"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Loader2 } from "lucide-react";

export default function SubmitButton({
  children,
  className = "btn btn-primary",
  pendingLabel,
  disabled = false,
}: {
  children: ReactNode;
  className?: string;
  pendingLabel?: string;
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className={className} disabled={pending || disabled}>
      {pending ? <Loader2 size={15} className="animate-spin" /> : null}
      {pending ? pendingLabel || "Working…" : children}
    </button>
  );
}
