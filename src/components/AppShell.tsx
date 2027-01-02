import type { ReactNode } from "react";
import Link from "next/link";
import { Sparkles } from "lucide-react";
import BrandMark from "./BrandMark";
import NavLinks from "./NavLinks";

export default function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen lg:flex">
      <aside className="sticky top-0 hidden h-screen w-[268px] shrink-0 flex-col overflow-y-auto border-r border-white/[0.06] bg-forest-deep px-5 py-6 text-[#f5f1e7] lg:flex">
        <Link href="/" className="mb-9 flex items-center gap-3 px-1.5" aria-label="VidPilot studio">
          <BrandMark size={40} />
          <span>
            <span className="display block text-[1.7rem] leading-none">VidPilot</span>
            <span className="mt-1.5 block text-[9px] font-medium uppercase tracking-[0.24em] text-white/40">
              Auto montage studio
            </span>
          </span>
        </Link>

        <p className="mb-3 px-3.5 text-[10px] font-semibold uppercase tracking-[0.18em] text-white/35">
          Studio
        </p>
        <NavLinks />

        <div className="mt-7 rounded-[22px] border border-white/[0.08] bg-white/[0.045] p-4">
          <span className="flex items-center gap-2 text-[12px] font-semibold text-white/85">
            <Sparkles size={15} className="text-lime" />
            What you get
          </span>
          <ul className="mt-3 space-y-2 text-[11px] leading-relaxed text-white/50">
            <li>2–3 minute videos</li>
            <li>Green-screen hook, music, text, effects</li>
            <li>Ready thumbnail image</li>
            <li>Download and upload to YouTube yourself</li>
          </ul>
        </div>

        <p className="mt-auto px-1 pt-7 text-[10px] leading-relaxed text-white/25">
          Upload · Edit · Download
        </p>
      </aside>

      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-line/80 bg-paper/85 backdrop-blur-xl lg:hidden">
          <div className="flex items-center justify-between px-4 pb-2.5 pt-3.5">
            <Link href="/" className="flex items-center gap-2.5">
              <BrandMark size={32} />
              <span className="display text-[1.35rem] leading-none">VidPilot</span>
            </Link>
          </div>
          <NavLinks variant="mobile" />
        </header>

        <main className="flex-1 px-4 pb-16 pt-6 sm:px-6 lg:px-9 lg:pt-9 xl:px-12">
          <div className="page-shell">{children}</div>
        </main>
      </div>
    </div>
  );
}
