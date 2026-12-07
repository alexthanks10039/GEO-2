"use client";

import { useEffect, useRef } from "react";

/**
 * Site side of «Свободная секция»: elements with an appearing animation get `is-in` when they come into view (or at
 * once), and background videos do not play for visitors who asked for less motion. Not rendered in the editor.
 * Without JavaScript nothing is hidden: the hidden start state needs `html.js` (app/layout.tsx).
 */
export function FreeSectionEffects() {
  const markerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const section = markerRef.current?.closest(".pk-free");
    if (!section) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      section.querySelectorAll<HTMLVideoElement>("video[data-pk-autoplay]").forEach((video) => video.pause());
    }
    const items = Array.from(section.querySelectorAll<HTMLElement>(".pk-anim"));
    if (!items.length) return;
    const show = (item: HTMLElement) => item.classList.add("is-in");
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const item = entry.target as HTMLElement;
          const repeats = item.dataset.pkOnce === "false";
          if (entry.isIntersecting) {
            show(item);
            if (!repeats) observer.unobserve(item);
          } else if (repeats) {
            item.classList.remove("is-in");
          }
        }
      },
      { threshold: 0.15 },
    );
    let frame = 0;
    const atOnce = items.filter((item) => item.dataset.pkTrigger === "load");
    // One frame later, so the start state is painted and the transition runs.
    if (atOnce.length) frame = requestAnimationFrame(() => atOnce.forEach(show));
    items.filter((item) => item.dataset.pkTrigger !== "load").forEach((item) => observer.observe(item));
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  return <span ref={markerRef} hidden />;
}
