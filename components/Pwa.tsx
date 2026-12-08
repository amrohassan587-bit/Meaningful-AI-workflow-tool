"use client";

import { useEffect } from "react";

/**
 * Browsers only offer the install prompt for a page whose service worker
 * controls it. The worker itself does no caching: Jarvis has no offline mode,
 * it just keeps the app installable.
 */
export default function Pwa() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const register = () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        /* installability is a bonus; never break the app over it */
      });
    };
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
  }, []);
  return null;
}
