const envOrigins = (process.env.JARVIS_ALLOWED_DEV_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The cloud preview hostname changes every session, so never hardcode it.
  // Set JARVIS_ALLOWED_DEV_ORIGINS (comma-separated) to add a specific host,
  // or rely on these defaults for local and agent-preview domains.
  allowedDevOrigins: [
    "localhost",
    "127.0.0.1",
    "*.freebuff.site",
    "*.agent37.app",
    ...envOrigins,
  ],
};

export default nextConfig;
