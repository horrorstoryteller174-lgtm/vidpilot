import type { Metadata } from "next";
import type { ReactNode } from "react";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "@fontsource-variable/fraunces";
import "./globals.css";
import AppShell from "@/components/AppShell";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    default: "VidPilot — Auto montage studio",
    template: "%s · VidPilot",
  },
  description:
    "Upload a screen recording and get a 2–3 minute edited video with a thumbnail, ready to download.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
