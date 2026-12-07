"use client";

import { useEffect, useRef, type RefObject } from "react";

/**
 * Accessibility for the Puck editor shell.
 *
 * 1. `usePuckA11yLabels` — Puck 0.23 leaves a few controls without names (axe: button-name, select-name,
 *    aria-prohibited-attr) and names its radio buttons after their JSON value («{"value":"auto"}»). A
 *    MutationObserver adds Russian names; it only writes when a value is missing or wrong, so it never loops.
 * 2. `useDialog` — our modal dialogs (publish checks, history, preview): Escape closes, focus moves in, Tab stays
 *    inside, focus returns to the button that opened it (review finding F37).
 */

function setIfDifferent(element: Element, name: string, value: string) {
  if (element.getAttribute(name) !== value) element.setAttribute(name, value);
}

function patch(root: HTMLElement) {
  root.querySelectorAll('[class*="_ViewportControls-zoomSelect_"]').forEach((element) => setIfDifferent(element, "aria-label", "Масштаб холста"));
  root.querySelectorAll('[class*="_ArrayField-addButton_"]').forEach((element) => setIfDifferent(element, "aria-label", "Добавить элемент"));
  root.querySelectorAll<HTMLInputElement>('input[type="radio"]').forEach((input) => {
    const text = input.closest("label")?.textContent?.trim();
    if (text) setIfDifferent(input, "aria-label", text);
  });
  root.querySelectorAll('[class*="_Loader_"][aria-label]:not([role])').forEach((element) => element.setAttribute("role", "status"));
}

export function usePuckA11yLabels(rootRef: RefObject<HTMLElement | null>, ready: boolean) {
  useEffect(() => {
    // The editor mounts after the «Загрузка…» screen: start only once it is there.
    const root = rootRef.current;
    if (!ready || !root) return;
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        patch(root);
      });
    };
    schedule();
    const observer = new MutationObserver(schedule);
    observer.observe(root, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [rootRef, ready]);
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function useDialog<T extends HTMLElement>(open: boolean, onClose: () => void) {
  const ref = useRef<T>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = ref.current;
    dialog?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialog) return;
      const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      opener?.focus();
    };
  }, [open]);

  return ref;
}
