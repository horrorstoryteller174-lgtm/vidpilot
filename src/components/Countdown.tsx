"use client";

import { useEffect, useState } from "react";
import { formatCountdown } from "@/lib/schedule";

export default function Countdown({
  targetMs,
  initial,
}: {
  targetMs: number;
  initial: string;
}) {
  const [label, setLabel] = useState(initial);

  useEffect(() => {
    const update = () => setLabel(formatCountdown(targetMs));
    update();
    const timer = window.setInterval(update, 30_000);
    return () => window.clearInterval(timer);
  }, [targetMs]);

  return <span suppressHydrationWarning>{label}</span>;
}
