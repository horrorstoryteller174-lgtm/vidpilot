"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ChartNoAxesCombined,
  Clapperboard,
  LayoutDashboard,
  MonitorPlay,
  Sparkles,
  TrendingUp,
} from "lucide-react";

const ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/pipeline", label: "Pipeline", icon: Clapperboard },
  { href: "/analytics", label: "Analytics", icon: ChartNoAxesCombined },
  { href: "/trends", label: "Trends", icon: TrendingUp },
  { href: "/coach", label: "Coach", icon: Sparkles },
  { href: "/channels", label: "Channels", icon: MonitorPlay },
];

export default function NavLinks({ variant = "sidebar" }: { variant?: "sidebar" | "mobile" }) {
  const pathname = usePathname();
  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);

  if (variant === "mobile") {
    return (
      <nav className="no-scrollbar flex gap-1.5 overflow-x-auto px-4 pb-3" aria-label="Main navigation">
        {ITEMS.map((item) => {
          const Icon = item.icon;
          const active = isActive(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2 text-[13px] font-medium transition-colors ${
                active
                  ? "bg-ink text-[#fffdf8]"
                  : "border border-line bg-white/70 text-ink-soft hover:text-ink"
              }`}
            >
              <Icon size={15} strokeWidth={1.9} />
              {item.label}
            </Link>
          );
        })}
      </nav>
    );
  }

  return (
    <nav className="flex flex-col gap-1" aria-label="Main navigation">
      {ITEMS.map((item) => {
        const Icon = item.icon;
        const active = isActive(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`group flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-[14px] font-medium transition-colors ${
              active
                ? "bg-lime text-forest-deep shadow-[0_12px_28px_-18px_rgba(201,243,108,0.9)]"
                : "text-white/65 hover:bg-white/[0.06] hover:text-white"
            }`}
          >
            <Icon
              size={18}
              strokeWidth={active ? 2.2 : 1.8}
              className={active ? "text-forest-deep" : "text-white/50 group-hover:text-white/85"}
            />
            {item.label}
            {active ? (
              <span className="ml-auto h-1.5 w-1.5 rounded-full bg-forest-deep/70" aria-hidden="true" />
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
