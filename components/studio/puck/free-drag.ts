"use client";

import { createUsePuck, useGetPuck } from "@puckeditor/core";
import { useEffect, useRef } from "react";
import {
  FREE_ELEMENT_KIND,
  GRID_COLUMNS,
  GRID_ROW,
  REFERENCE_WIDTH,
  alignBoxes,
  boxFor,
  boxFromRect,
  isFreeElement,
  normalizeBox,
  screenForWidth,
  snap,
  withBox,
  type AlignMode,
  type Box,
  type FreeElementType,
  type FreePosition,
  type Screen,
} from "@/components/studio/puck/free-layout";
import { freeGroup, useFreeGroup } from "@/components/studio/puck/free-group";

/**
 * Canvas tools for «Свободная секция» elements (debug list 6):
 * - mouse: press on an element and move — it follows the pointer; press on its corner — resize. Edges and centres
 *   snap to the other elements and to the section (red guides), otherwise to the grid (48 columns × 8 px). Shift —
 *   no snapping. Under 3 px it stays a click (Puck selects the element). Locked elements do not move.
 * - several at once: Shift + click adds an element to the group (free-group.ts) or takes it out; moving any member
 *   moves the whole group, arrows and Delete act on the group, the action bar aligns it. A plain click elsewhere
 *   ends the group.
 * - keyboard (a free element selected, focus not in a field): arrows move one grid step, Shift+arrows — 1 px /
 *   0.1 %; Delete/Backspace removes the element.
 * - phone «auto» (flow): the first move on the phone freezes the flow into phone boxes for the whole section
 *   (`mobileMode: "manual"`), then the move continues.
 * - a copy made by «Дублировать» lands exactly on the original: it is shifted by a grid step.
 * Every change is one Puck `replace`/`remove`, so undo/redo, autosave and publish work as for any edit.
 */

const usePuck = createUsePuck();
const SNAP_PX = 6;

type PuckGetter = ReturnType<typeof useGetPuck>;
type Rect = { left: number; top: number; width: number; height: number };
type ItemLike = { type: string; props: Record<string, unknown> };

/** The screen chosen above the canvas (not the iframe width: with «auto» zoom they can differ). */
function currentScreen(getPuck: PuckGetter, fallbackWidth: number): Screen {
  const chosen = getPuck().appState.ui.viewports.current.width;
  return screenForWidth(typeof chosen === "number" ? chosen : fallbackWidth);
}

function relativeRect(element: Element, section: DOMRect): Rect {
  const rect = element.getBoundingClientRect();
  return { left: rect.left - section.left, top: rect.top - section.top, width: rect.width, height: rect.height };
}

function sectionIdOf(sectionElement: HTMLElement): string | null {
  return sectionElement.closest("[data-puck-component]")?.getAttribute("data-puck-component") ?? null;
}

function findElement(frameDocument: Document, id: string): HTMLElement | null {
  return Array.from(frameDocument.querySelectorAll<HTMLElement>("[data-pk-el][data-puck-component]")).find((node) => node.getAttribute("data-puck-component") === id) ?? null;
}

const canvasDocument = () => document.querySelector<HTMLIFrameElement>(".puck-studio-editor iframe")?.contentDocument ?? undefined;

function replaceItem(getPuck: PuckGetter, id: string, props: Record<string, unknown>) {
  const puck = getPuck();
  const item = puck.getItemById(id);
  const selector = puck.getSelectorForId(id);
  if (!item || !selector) return;
  puck.dispatch({ type: "replace", destinationIndex: selector.index, destinationZone: selector.zone, data: { ...item, props: { ...item.props, ...props } } });
}

/** Changes several children of one section in one step (one undo). `change` returns new props or null to remove. */
function changeChildren(getPuck: PuckGetter, sectionId: string, change: (child: ItemLike) => Record<string, unknown> | null | undefined) {
  const section = getPuck().getItemById(sectionId);
  if (!section) return;
  const children = ((section.props as { content?: ItemLike[] }).content ?? []).flatMap((child) => {
    const next = change(child);
    if (next === null) return [];
    return [next ? { ...child, props: { ...child.props, ...next } } : child];
  });
  replaceItem(getPuck, sectionId, { content: children });
}

/**
 * Phone «auto» → «manual»: measures the flow as it is on the canvas and stores a phone box for every element of the
 * section, plus the section height. Returns false if the section is already manual or cannot be measured.
 */
function freezePhoneFlow(getPuck: PuckGetter, sectionElement: HTMLElement): boolean {
  if (sectionElement.getAttribute("data-mobile") === "manual") return false;
  const sectionId = sectionIdOf(sectionElement);
  const puck = getPuck();
  const section = sectionId ? puck.getItemById(sectionId) : undefined;
  if (!sectionId || !section) return false;
  const sectionRect = sectionElement.getBoundingClientRect();
  const width = sectionRect.width;
  const boxes = new Map<string, Box>();
  sectionElement.querySelectorAll<HTMLElement>("[data-pk-el][data-puck-component]").forEach((node) => {
    const id = node.getAttribute("data-puck-component");
    if (id) boxes.set(id, boxFromRect(relativeRect(node, sectionRect), width, "mobile"));
  });
  const children = ((section.props as { content?: ItemLike[] }).content ?? []).map((child) => {
    const box = boxes.get(String(child.props.id));
    return box ? { ...child, props: { ...child.props, position: withBox(child.props.position as FreePosition | undefined, "mobile", box) } } : child;
  });
  replaceItem(getPuck, sectionId, {
    content: children,
    mobileMode: "manual",
    heightMobile: Math.round((sectionRect.height * REFERENCE_WIDTH.mobile) / width),
  });
  return true;
}

function clearGuides(section: HTMLElement) {
  section.querySelectorAll(".pk-guide").forEach((guide) => guide.remove());
}

function showGuide(section: HTMLElement, axis: "x" | "y", at: number | null) {
  if (at === null) return;
  const guide = section.ownerDocument.createElement("div");
  guide.className = "pk-guide pk-guide-" + axis;
  guide.style.setProperty(axis === "x" ? "left" : "top", at + "px");
  section.appendChild(guide);
}

function preview(element: HTMLElement, rect: Rect, withHeight: boolean) {
  // Live preview without touching Puck data (inline !important beats the stylesheet).
  element.style.setProperty("position", "absolute", "important");
  element.style.setProperty("left", rect.left + "px", "important");
  element.style.setProperty("top", rect.top + "px", "important");
  element.style.setProperty("width", rect.width + "px", "important");
  if (withHeight) element.style.setProperty("height", rect.height + "px", "important");
}

function endPreview(element: HTMLElement) {
  for (const name of ["position", "left", "top", "width", "height"]) element.style.removeProperty(name);
}

/** The group's section on the canvas, if all members are in one. */
function groupSection(frameDocument: Document, ids: string[]): HTMLElement | null {
  const sections = new Set(ids.map((id) => findElement(frameDocument, id)?.closest<HTMLElement>(".pk-free") ?? null));
  const [section] = Array.from(sections);
  return sections.size === 1 ? section : null;
}

/** «Выровнять» in the action bar: the group on the screen chosen above the canvas, in one step. */
export function alignFreeGroup(getPuck: PuckGetter, mode: AlignMode) {
  const frameDocument = canvasDocument();
  const ids = freeGroup.get();
  const section = frameDocument && ids.length > 1 ? groupSection(frameDocument, ids) : null;
  const sectionId = section ? sectionIdOf(section) : null;
  if (!frameDocument || !section || !sectionId) return;
  const screen = currentScreen(getPuck, frameDocument.defaultView?.innerWidth ?? 1440);
  if (screen === "mobile") freezePhoneFlow(getPuck, section);
  const members = ids.map((id) => getPuck().getItemById(id)).filter((item): item is NonNullable<typeof item> => Boolean(item) && isFreeElement(item!.type));
  const boxes = alignBoxes(
    members.map((item) => ({ box: boxFor(item.props.position as FreePosition | undefined, screen), kind: FREE_ELEMENT_KIND[item.type as FreeElementType] })),
    mode,
    screen,
  );
  const next = new Map(members.map((item, index) => [String(item.props.id), boxes[index]]));
  changeChildren(getPuck, sectionId, (child) => {
    const box = next.get(String(child.props.id));
    return box && !child.props.locked ? { position: withBox(child.props.position as FreePosition | undefined, screen, box) } : undefined;
  });
}

export function useFreeDrag(frameDocument: Document | undefined) {
  const getPuck = useGetPuck();
  const group = useFreeGroup();

  // ---------- mouse ----------
  useEffect(() => {
    if (!frameDocument) return;

    const onPointerDown = (event: PointerEvent) => {
      // The canvas is an iframe with its own Element class: `instanceof Element` from here is always false.
      const target = event.target as Element | null;
      if (event.button !== 0 || typeof target?.closest !== "function") return;
      // Puck's action bar lives in the canvas too: its buttons («Выровнять», «Слой выше») act on the group.
      if (target.closest('[class*="ActionBar"], [class*="actionsOverlay"]')) return;
      const element = target.closest<HTMLElement>("[data-pk-el][data-puck-component]");
      const section = element?.closest<HTMLElement>(".pk-free");
      const id = element?.getAttribute("data-puck-component");
      const view = frameDocument.defaultView;
      if (!element || !section || !id || !view) {
        if (!event.shiftKey) freeGroup.clear();
        return;
      }
      const selectedBefore = getPuck().selectedItem;
      const selectedId = selectedBefore && isFreeElement(selectedBefore.type) ? String(selectedBefore.props.id) : undefined;
      if (!event.shiftKey && !freeGroup.has(id)) freeGroup.clear();
      const resizing = Boolean(target.closest("[data-pk-resize]"));
      const isSquare = element.hasAttribute("data-pk-square");
      const screen = currentScreen(getPuck, view.innerWidth);
      // Members moving with this element (a group of one is no group).
      const together = () => {
        const ids = freeGroup.get();
        if (resizing || ids.length < 2 || !ids.includes(id)) return [];
        return ids
          .filter((member) => member !== id)
          .map((member) => findElement(frameDocument, member))
          .filter((node): node is HTMLElement => Boolean(node) && node!.closest(".pk-free") === section && !node!.hasAttribute("data-pk-locked"));
      };
      if (element.hasAttribute("data-pk-locked") && !event.shiftKey) return;

      let sectionRect = section.getBoundingClientRect();
      let start = relativeRect(element, sectionRect);
      const startX = event.clientX;
      const startY = event.clientY;
      let moved = false;
      let next: Rect | null = null;
      let xLines: number[] = [];
      let yLines: number[] = [];
      let others: Array<{ node: HTMLElement; start: Rect; square: boolean }> = [];

      const begin = () => {
        // Phone flow → manual boxes first (same picture), then measure for snapping.
        if (screen === "mobile") freezePhoneFlow(getPuck, section);
        sectionRect = section.getBoundingClientRect();
        start = relativeRect(element, sectionRect);
        others = together().map((node) => ({ node, start: relativeRect(node, sectionRect), square: node.hasAttribute("data-pk-square") }));
        const moving = new Set<Element>([element, ...others.map(({ node }) => node)]);
        xLines = [0, sectionRect.width / 2, sectionRect.width];
        yLines = [0, sectionRect.height / 2, sectionRect.height];
        section.querySelectorAll<HTMLElement>("[data-pk-el][data-puck-component]").forEach((node) => {
          if (moving.has(node)) return;
          const rect = relativeRect(node, sectionRect);
          xLines.push(rect.left, rect.left + rect.width / 2, rect.left + rect.width);
          yLines.push(rect.top, rect.top + rect.height / 2, rect.top + rect.height);
        });
        section.classList.add("is-dragging");
      };

      const onMove = (move: PointerEvent) => {
        const dx = move.clientX - startX;
        const dy = move.clientY - startY;
        if (!moved && Math.hypot(dx, dy) < 3) return;
        if (element.hasAttribute("data-pk-locked")) return;
        if (!moved) begin();
        moved = true;
        const free = move.shiftKey;
        const stepX = free ? 0 : sectionRect.width / GRID_COLUMNS;
        const stepY = free ? 0 : (GRID_ROW * sectionRect.width) / REFERENCE_WIDTH[screen];
        const xs = free ? [] : xLines;
        const ys = free ? [] : yLines;
        clearGuides(section);
        if (resizing) {
          const right = snap(start.left + start.width + dx, 0, xs, SNAP_PX, stepX);
          const width = Math.max(12, right.value - start.left);
          const bottom = isSquare ? { value: start.top + width, guide: null } : snap(start.top + start.height + dy, 0, ys, SNAP_PX, stepY);
          next = { left: start.left, top: start.top, width, height: Math.max(isSquare ? 12 : 1, bottom.value - start.top) };
          showGuide(section, "x", right.guide);
          showGuide(section, "y", bottom.guide);
        } else {
          const x = snap(start.left + dx, start.width, xs, SNAP_PX, stepX);
          const y = snap(start.top + dy, start.height, ys, SNAP_PX, stepY);
          next = { left: x.value, top: y.value, width: start.width, height: start.height };
          showGuide(section, "x", x.guide);
          showGuide(section, "y", y.guide);
        }
        preview(element, next, !isSquare);
        const shiftX = next.left - start.left;
        const shiftY = next.top - start.top;
        for (const other of others) preview(other.node, { ...other.start, left: other.start.left + shiftX, top: other.start.top + shiftY }, !other.square);
      };

      const onUp = (up: PointerEvent) => {
        view.removeEventListener("pointermove", onMove);
        view.removeEventListener("pointerup", onUp);
        section.classList.remove("is-dragging");
        clearGuides(section);
        endPreview(element);
        others.forEach(({ node }) => endPreview(node));
        if (!moved || !next) {
          // Shift + click: in or out of the group (the element chosen before comes along).
          if (up.shiftKey && !moved) freeGroup.toggle(id, selectedId && findElement(frameDocument, selectedId)?.closest(".pk-free") === section ? selectedId : undefined);
          return;
        }
        const sectionId = sectionIdOf(section);
        const boxes = new Map<string, Box>([[id, boxFromRect({ ...next, height: isSquare ? next.width : next.height }, sectionRect.width, screen)]]);
        const shiftX = next.left - start.left;
        const shiftY = next.top - start.top;
        for (const other of others) {
          const otherId = other.node.getAttribute("data-puck-component");
          const rect = { ...other.start, left: other.start.left + shiftX, top: other.start.top + shiftY };
          if (otherId) boxes.set(otherId, boxFromRect({ ...rect, height: other.square ? rect.width : rect.height }, sectionRect.width, screen));
        }
        if (sectionId && boxes.size > 1) {
          changeChildren(getPuck, sectionId, (child) => {
            const box = boxes.get(String(child.props.id));
            return box ? { position: withBox(child.props.position as FreePosition | undefined, screen, box) } : undefined;
          });
        } else {
          const item = getPuck().getItemById(id);
          if (!item) return;
          replaceItem(getPuck, id, { position: withBox(item.props.position as FreePosition | undefined, screen, boxes.get(id) as Box) });
        }
        const selector = getPuck().getSelectorForId(id);
        if (selector) getPuck().dispatch({ type: "setUi", ui: { itemSelector: selector } });
      };

      view.addEventListener("pointermove", onMove);
      view.addEventListener("pointerup", onUp);
    };

    frameDocument.addEventListener("pointerdown", onPointerDown);
    return () => frameDocument.removeEventListener("pointerdown", onPointerDown);
  }, [frameDocument, getPuck]);

  // ---------- keyboard ----------
  useEffect(() => {
    if (!frameDocument) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const active = event.target as HTMLElement | null;
      if (active && (active.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName ?? ""))) return;
      // In the editor window only when nothing else has focus (Backspace on a sidebar button must not delete).
      if (event.currentTarget === window && active !== document.body) return;
      const puck = getPuck();
      const item = puck.selectedItem;
      if (!item || !isFreeElement(item.type)) return;
      const id = String(item.props.id);
      const members = freeGroup.get().length > 1 && freeGroup.has(id) ? freeGroup.get() : [id];
      const node = findElement(frameDocument, id);
      const section = node?.closest<HTMLElement>(".pk-free");
      const sectionId = section ? sectionIdOf(section) : null;
      if (event.key === "Escape" && freeGroup.get().length) {
        freeGroup.clear();
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        if (members.length > 1 && sectionId) {
          changeChildren(getPuck, sectionId, (child) => (members.includes(String(child.props.id)) ? null : undefined));
          freeGroup.clear();
          return;
        }
        const selector = puck.getSelectorForId(id);
        if (selector) puck.dispatch({ type: "remove", index: selector.index, zone: selector.zone });
        return;
      }
      const deltas: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
      const delta = deltas[event.key];
      if (!delta || (members.length === 1 && (item.props as { locked?: boolean }).locked)) return;
      event.preventDefault();
      const view = frameDocument.defaultView;
      const screen = currentScreen(getPuck, view?.innerWidth ?? 1440);
      // Phone flow: the first arrow freezes the flow into manual boxes (same picture); the next ones move.
      if (screen === "mobile" && section && freezePhoneFlow(getPuck, section)) return;
      const stepX = event.shiftKey ? 0.1 : 100 / GRID_COLUMNS;
      const stepY = event.shiftKey ? 1 : GRID_ROW;
      const move = (position: FreePosition | undefined) => {
        const box = boxFor(position, screen);
        return withBox(position, screen, normalizeBox({ ...box, x: box.x + delta[0] * stepX, y: box.y + delta[1] * stepY }));
      };
      if (members.length > 1 && sectionId) {
        changeChildren(getPuck, sectionId, (child) =>
          members.includes(String(child.props.id)) && !child.props.locked ? { position: move(child.props.position as FreePosition | undefined) } : undefined,
        );
        return;
      }
      replaceItem(getPuck, id, { position: move(getPuck().getItemById(id)?.props.position as FreePosition | undefined) });
    };
    frameDocument.addEventListener("keydown", onKeyDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      frameDocument.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [frameDocument, getPuck]);

  // ---------- the group on the canvas, and «Дублировать» ----------
  const signature = usePuck((puck) =>
    JSON.stringify(
      puck.appState.data.content
        .filter((block) => block.type === "FreeSectionBlock")
        .map((block) =>
          ((block.props as { content?: ItemLike[] }).content ?? []).map((child) => {
            const desktop = (child.props.position as FreePosition | undefined)?.desktop;
            return [String(child.props.id), desktop ? `${desktop.x}:${desktop.y}` : ""];
          }),
        ),
    ),
  );

  useEffect(() => {
    if (!frameDocument) return;
    // After every change of the page the canvas may have new nodes: mark the members again.
    frameDocument.querySelectorAll("[data-pk-group]").forEach((node) => node.removeAttribute("data-pk-group"));
    for (const member of group) findElement(frameDocument, member)?.setAttribute("data-pk-group", "");
  }, [frameDocument, group, signature]);

  const knownRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    const sections = JSON.parse(signature) as Array<Array<[string, string]>>;
    const ids = new Set(sections.flat().map(([id]) => id));
    freeGroup.keep(ids);
    const known = knownRef.current;
    knownRef.current = ids;
    if (!known) return; // first render: nothing is «new»
    for (const children of sections) {
      for (const [id, place] of children) {
        if (known.has(id) || !place) continue;
        if (!children.some(([other, otherPlace]) => other !== id && otherPlace === place)) continue;
        const item = getPuck().getItemById(id);
        const position = item?.props.position as FreePosition | undefined;
        if (!position?.desktop) continue;
        const shift = (box: Box, screen: Screen) =>
          normalizeBox({ ...box, x: box.x + 100 / GRID_COLUMNS, y: box.y + (GRID_ROW * 2 * REFERENCE_WIDTH[screen]) / REFERENCE_WIDTH.desktop });
        const next: FreePosition = { desktop: shift(position.desktop, "desktop") };
        if (position.tablet) next.tablet = shift(position.tablet, "tablet");
        if (position.mobile) next.mobile = shift(position.mobile, "mobile");
        replaceItem(getPuck, id, { position: next });
      }
    }
  }, [signature, getPuck]);
}
