"use client";

import { createUsePuck, useGetPuck } from "@puckeditor/core";
import { GripVertical } from "lucide-react";
import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { FREE_ELEMENT_TYPES } from "@/components/studio/puck/free-layout";
import { ROOT_ZONE } from "@/components/studio/puck/sections-panel";

/**
 * «Блоки» palette tile, two zones (owner request 2026-12-02):
 * - left — a click (or Enter on the focused tile) adds the block right after the selected section and opens it;
 *   with nothing selected — at the end of the page. Page order itself lives in «Секции».
 * - right (⠿) — drag onto the canvas.
 * Puck's tile is already a focusable drag source (role="button"), so the left zone is not a second button inside it
 * (axe: nested-interactive): the tile itself takes Enter/Space. The left zone marks its pointerdown as handled, so
 * dnd-kit does not start a drag from it (see canvas-controls.tsx). Puck renders every tile twice (a static copy under
 * the draggable one); the static copy is hidden from screen readers.
 */

const usePuck = createUsePuck();
/** Blocks that may not go inside a «Секция-контейнер» slot (config.tsx → SectionBlock.content.disallow). */
const ROOT_ONLY = new Set(["HeroBlock", "SectionBlock", "FreeSectionBlock"]);
const FREE_ELEMENTS = new Set<string>(FREE_ELEMENT_TYPES);

function markAsHandled(event: ReactPointerEvent) {
  const native = event.nativeEvent;
  if (!("sensor" in native)) Object.defineProperty(native, "sensor", { value: null, writable: true, configurable: true });
}

function scrollCanvasTo(id: string) {
  const frame = document.querySelector<HTMLIFrameElement>(".puck-studio-editor iframe");
  const target = Array.from(frame?.contentDocument?.querySelectorAll<HTMLElement>("[data-puck-component]") ?? []).find(
    (element) => element.getAttribute("data-puck-component") === id,
  );
  // Scroll only the canvas document: scrollIntoView would also scroll the Studio page around the iframe.
  const view = frame?.contentWindow;
  if (target && view) view.scrollTo({ top: target.getBoundingClientRect().top + view.scrollY - 16, behavior: "smooth" });
}

export function DrawerItem({ name }: { name: string; children: ReactNode }) {
  const getPuck = useGetPuck();
  const label = usePuck((puck) => puck.config.components[name]?.label ?? name);
  const rootRef = useRef<HTMLDivElement>(null);
  // Synced with «Секции»: position of this block on the page (first one, top level), 0 when it is not there.
  const position = usePuck((puck) => puck.appState.data.content.findIndex((item) => item.type === name) + 1);
  const copies = usePuck((puck) => puck.appState.data.content.filter((item) => item.type === name).length);

  // Inside each category the tiles follow the page order, like «Секции»; blocks not on the page come after.
  useEffect(() => {
    const cell = rootRef.current?.closest<HTMLElement>('[class*="_Drawer-draggable_"]');
    if (cell) cell.style.order = String(position || 1000);
  }, [position]);

  // Read from refs in the keyboard listener below, so it always uses the newest editor state.
  const add = () => {
    const puck = getPuck();
    let zone = ROOT_ZONE;
    let index = puck.appState.data.content.length;
    const selected = puck.appState.ui.itemSelector;
    if (selected) {
      const selectedZone = selected.zone ?? ROOT_ZONE;
      if (selectedZone === ROOT_ZONE || !ROOT_ONLY.has(name)) {
        zone = selectedZone;
        index = selected.index + 1;
      } else {
        // Inside a container but this block is page-level only: put it after the container.
        const parent = puck.getSelectorForId(selectedZone.split(":")[0]);
        if (parent) {
          zone = parent.zone;
          index = parent.index + 1;
        }
      }
    }
    if (FREE_ELEMENTS.has(name)) {
      // Free-layout elements live inside a «Свободная секция»: the selected one (or the one holding the selected
      // element), else the first on the page.
      const selectedItem = selected ? puck.getItemBySelector(selected) : undefined;
      const sectionId =
        selectedItem?.type === "FreeSectionBlock" ? String(selectedItem.props.id)
        : selected?.zone && selected.zone !== ROOT_ZONE && puck.getItemById(selected.zone.split(":")[0])?.type === "FreeSectionBlock" ? selected.zone.split(":")[0]
        : String(puck.appState.data.content.find((item) => item.type === "FreeSectionBlock")?.props.id ?? "");
      const section = sectionId ? puck.getItemById(sectionId) : undefined;
      if (!section) {
        window.alert("Сначала добавьте «Свободную секцию» — элементы кладутся внутрь неё.");
        return;
      }
      zone = `${sectionId}:content`;
      const children = (section.props as { content?: unknown[] }).content ?? [];
      index = children.length;
      const id = `${name}-${Date.now().toString(36)}`;
      puck.dispatch({ type: "insert", componentType: name, destinationIndex: index, destinationZone: zone, id });
      const inserted = getPuck().getItemById(id);
      if (inserted) {
        // Do not stack new elements on top of each other.
        const step = children.length;
        const base = (inserted.props as { position?: { desktop: { x: number; y: number; w: number; h: number } } }).position?.desktop ?? { x: 4, y: 40, w: 12, h: 100 };
        const position = { desktop: { ...base, x: 4 + ((step * 13) % 80), y: 32 + Math.floor(step / 6) * 140 } };
        puck.dispatch({ type: "replace", destinationIndex: index, destinationZone: zone, data: { ...inserted, props: { ...inserted.props, position } } });
      }
      puck.dispatch({ type: "setUi", ui: { itemSelector: { index, zone }, rightSideBarVisible: true } });
      return;
    }
    const id = `${name}-${Date.now().toString(36)}`;
    puck.dispatch({ type: "insert", componentType: name, destinationIndex: index, destinationZone: zone, id });
    const selector = getPuck().getSelectorForId(id);
    if (!selector) return;
    puck.dispatch({ type: "setUi", ui: { itemSelector: selector, rightSideBarVisible: true } });
    window.setTimeout(() => scrollCanvasTo(id), 50);
  };
  const addRef = useRef(add);
  useEffect(() => {
    addRef.current = add;
  });

  useEffect(() => {
    const tile = rootRef.current?.closest<HTMLElement>("[data-puck-drawer-item]");
    if (!tile) return;
    if (!tile.getAttribute("data-testid")) {
      // Puck's static copy under the draggable tile.
      rootRef.current?.setAttribute("aria-hidden", "true");
      return;
    }
    // The name starts with the visible text (axe: label-content-name-mismatch).
    tile.setAttribute("aria-label", `${label} ${position ? (copies > 1 ? `на странице ×${copies} · + ещё` : "на странице · + ещё") : "+ добавить"}. Enter — после выбранной секции; или перетащите на холст`);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target !== tile || (event.key !== "Enter" && event.key !== " ")) return;
      event.preventDefault();
      addRef.current();
    };
    tile.addEventListener("keydown", onKeyDown);
    return () => tile.removeEventListener("keydown", onKeyDown);
  }, [label, position, copies]);

  return (
    <div className="puck-drawer-item" ref={rootRef}>
      <span className="puck-drawer-open" onPointerDownCapture={markAsHandled} onClick={add} title="Клик — добавить после выбранной секции. Или перетащите ⠿ на холст">
        <b className={position ? "" : "is-new"}>{position ? String(position).padStart(2, "0") : "+"}</b>
        <span className="puck-drawer-text">
          <strong>{label}</strong>
          <small>{position ? (copies > 1 ? `на странице ×${copies} · + ещё` : "на странице · + ещё") : "+ добавить"}</small>
        </span>
      </span>
      <span className="puck-drawer-drag" title="Перетащите на холст" aria-hidden="true">
        <GripVertical size={16} />
      </span>
    </div>
  );
}
