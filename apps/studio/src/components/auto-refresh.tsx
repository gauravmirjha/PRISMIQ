"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Keeps a live run current. Pauses while the tab is hidden. */
export function AutoRefresh({ every = 2000 }: { every?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => document.visibilityState === "visible" && router.refresh(), every);
    return () => clearInterval(id);
  }, [router, every]);
  return null;
}
