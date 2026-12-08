import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Jarvis — PR review intelligence",
  description:
    "A deterministic git-diff risk engine with an optional, narrowly scoped AI review pass. Rules first, AI second, human decides.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
