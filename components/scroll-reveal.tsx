"use client";

import { Children, cloneElement, isValidElement, useEffect, useRef, type CSSProperties, type ReactElement, type ReactNode } from "react";

/**
 * Scroll reveal without hiding content from people or machines:
 * - Server HTML is fully visible. Content is hidden for the entrance animation only when the
 *   `js` class is on <html> (set by the inline script in app/layout.tsx) AND the user has no
 *   reduced-motion preference — both decided in CSS (components/theme.css → "Reveal").
 * - Revealed once when 8% of the element enters the viewport; anything the user already
 *   scrolled past (e.g. jumped with End/anchor) is revealed immediately, never left blank.
 * Replaces the previous Motion-based version, which rendered opacity:0 into the HTML and kept
 * sections invisible until JS loaded (and hid them from axe and full-page screenshots).
 */
function useReveal<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const reveal = () => element.setAttribute("data-revealed", "");
    if (typeof IntersectionObserver === "undefined") {
      reveal();
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting || entry.boundingClientRect.bottom < 0) {
            reveal();
            observer.disconnect();
          }
        }
      },
      { threshold: 0.08 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return ref;
}

export function Reveal({ children, className = "" }: { children: ReactNode; className?: string; delay?: number; distance?: number }) {
  const ref = useReveal<HTMLDivElement>();
  return <div ref={ref} className={className} data-reveal="">{children}</div>;
}

export function Stagger({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useReveal<HTMLDivElement>();
  let index = 0;
  const items = Children.map(children, (child) => {
    if (!isValidElement(child)) return child;
    const element = child as ReactElement<{ style?: CSSProperties }>;
    const style = { ...(element.props.style ?? {}), "--reveal-index": index++ } as CSSProperties;
    return cloneElement(element, { style });
  });
  return <div ref={ref} className={className} data-reveal-group="">{items}</div>;
}

export function StaggerItem({ children, className = "", style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return <div className={className} data-reveal-item="" style={style}>{children}</div>;
}
