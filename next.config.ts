import type { NextConfig } from "next";

// Extra public hostnames for previews behind a proxy.
// Example: NEXT_ALLOWED_DEV_ORIGINS=my-preview.example.com
const previewHosts = (process.env.NEXT_ALLOWED_DEV_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const serverActionOrigins = [...previewHosts];
if (process.env.APP_URL) {
  try {
    const host = new URL(process.env.APP_URL).host;
    if (host && !serverActionOrigins.includes(host)) serverActionOrigins.push(host);
  } catch {
    // Ignore malformed APP_URL values.
  }
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  images: { unoptimized: true },
  ...(previewHosts.length > 0 ? { allowedDevOrigins: previewHosts } : {}),
  ...(serverActionOrigins.length > 0
    ? { experimental: { serverActions: { allowedOrigins: serverActionOrigins } } }
    : {}),
};

export default nextConfig;
