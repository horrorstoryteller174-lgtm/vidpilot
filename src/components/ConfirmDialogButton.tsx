"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import SubmitButton from "./SubmitButton";

export default function ConfirmDialogButton({
  action,
  fields,
  title,
  message,
  confirmLabel,
  triggerClassName = "btn btn-ghost btn-sm",
  confirmClassName = "btn btn-danger",
  children,
}: {
  action: (formData: FormData) => void | Promise<void>;
  fields: Record<string, string>;
  title: string;
  message: string;
  confirmLabel: string;
  triggerClassName?: string;
  confirmClassName?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button type="button" className={triggerClassName} onClick={() => setOpen(true)}>
        {children}
      </button>
      {open ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-forest-deep/55 p-4 backdrop-blur-sm"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="card w-full max-w-md p-6 fade-up"
          >
            <div className="flex items-start justify-between gap-4">
              <h2 id={titleId} className="display text-[1.7rem]">
                {title}
              </h2>
              <button
                type="button"
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-black/5 hover:text-ink"
                onClick={() => setOpen(false)}
                aria-label="Close dialog"
              >
                <X size={17} />
              </button>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-ink-soft">{message}</p>
            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <button type="button" className="btn btn-soft" onClick={() => setOpen(false)} autoFocus>
                Cancel
              </button>
              <form action={action}>
                {Object.entries(fields).map(([name, value]) => (
                  <input key={name} type="hidden" name={name} value={value} />
                ))}
                <SubmitButton className={confirmClassName} pendingLabel="Working…">
                  {confirmLabel}
                </SubmitButton>
              </form>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
