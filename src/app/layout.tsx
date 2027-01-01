import type { Metadata } from "next";
import type { ReactNode } from "react";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "@fontsource-variable/fraunces";
import "./globals.css";
import AppShell from "@/components/AppShell";
import { getAutomation, listChannels } from "@/lib/data";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    default: "VidPilot — YouTube on autopilot",
    template: "%s · VidPilot",
  },
  description:
    "VidPilot plans, renders, optimizes, uploads and improves YouTube videos without manual work.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const channels = listChannels();
  const activeChannel = channels.find((channel) => channel.isActive) ?? channels[0];
  const automation = activeChannel ? getAutomation(activeChannel.id) : null;

  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>
        <AppShell
          channels={channels}
          activeChannel={activeChannel}
          automation={automation}
        >
          {children}
        </AppShell>
      </body>
    </html>
  );
}
