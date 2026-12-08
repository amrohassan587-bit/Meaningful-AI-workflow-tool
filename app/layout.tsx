import type { Metadata, Viewport } from "next";
import Pwa from "../components/Pwa";
import "./globals.css";

export const metadata: Metadata = {
  title: "Jarvis — PR review intelligence",
  description:
    "A deterministic git-diff risk engine with an optional, narrowly scoped AI review pass. Rules first, AI second, human decides.",
  applicationName: "Jarvis",
  appleWebApp: {
    capable: true,
    title: "Jarvis",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#070b12",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        {children}
        <Pwa />
      </body>
    </html>
  );
}
