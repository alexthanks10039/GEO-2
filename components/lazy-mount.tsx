"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Renders `children` only when the placeholder comes within `rootMargin` of the viewport.
 * Used for below-the-fold WebGL scenes: building the terrain is a long main-thread task,
 * so it should not compete with the first screen.
 */
export function LazyMount({ children, rootMargin = "400px", className }: { children: ReactNode; rootMargin?: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (typeof IntersectionObserver === "undefined") {
      const timer = window.setTimeout(() => setVisible(true), 0);
      return () => window.clearTimeout(timer);
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin });
    observer.observe(element);
    return () => observer.disconnect();
  }, [rootMargin]);

  return <div ref={ref} className={className} style={{ position: "absolute", inset: 0 }}>{visible ? children : null}</div>;
}
