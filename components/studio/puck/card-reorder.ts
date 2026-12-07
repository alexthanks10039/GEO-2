"use client";

import { createUsePuck, useGetPuck } from "@puckeditor/core";
import { useEffect } from "react";

/**
 * Reordering the cards of a block right on the canvas (debug list 33): «←/→» on a card (also by keyboard), or drag it
 * by its grip onto another card. One Puck `replace` of the block, so undo, autosave and publishing work as usual.
 * The markup comes from card-tools.tsx.
 */

type PuckGetter = ReturnType<typeof useGetPuck>;
const usePuck = createUsePuck();

/** The list with the item moved from one place to another. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  if (from < 0 || from >= next.length) return next;
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(next.length, to)), 0, item);
  return next;
}

function reorder(getPuck: PuckGetter, blockId: string, field: string, from: number, to: number): boolean {
  const puck = getPuck();
  const item = puck.getItemById(blockId);
  const selector = puck.getSelectorForId(blockId);
  const list = item ? (item.props as Record<string, unknown>)[field] : undefined;
  if (!item || !selector || !Array.isArray(list) || from === to || to < 0 || to >= list.length) return false;
  puck.dispatch({ type: "replace", destinationIndex: selector.index, destinationZone: selector.zone, data: { ...item, props: { ...item.props, [field]: moveItem(list, from, to) } } });
  puck.dispatch({ type: "setUi", ui: { itemSelector: selector } });
  return true;
}

function placeOf(target: Element) {
  const card = target.closest<HTMLElement>("[data-pk-card]");
  const list = card?.closest<HTMLElement>("[data-pk-cards]");
  const block = list?.closest<HTMLElement>("[data-puck-component]");
  const field = list?.getAttribute("data-pk-cards");
  const blockId = block?.getAttribute("data-puck-component");
  if (!card || !list || !field || !blockId) return null;
  return { card, list, field, blockId, index: Number(card.getAttribute("data-pk-card")) };
}

export function useCardReorder(frameDocument: Document | undefined) {
  const getPuck = useGetPuck();
  const selectedId = usePuck((puck) => (puck.selectedItem ? String(puck.selectedItem.props.id) : ""));

  // Puck lets clicks reach a block only once it is selected: the selected block shows its cards' tools.
  useEffect(() => {
    if (!frameDocument) return;
    frameDocument.querySelectorAll("[data-pk-selected]").forEach((node) => node.removeAttribute("data-pk-selected"));
    if (!selectedId) return;
    Array.from(frameDocument.querySelectorAll<HTMLElement>("[data-puck-component]"))
      .find((node) => node.getAttribute("data-puck-component") === selectedId)
      ?.setAttribute("data-pk-selected", "");
  });

  useEffect(() => {
    if (!frameDocument) return;

    const onClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      const button = typeof target?.closest === "function" ? target.closest<HTMLElement>("[data-pk-card-move]") : null;
      const place = button ? placeOf(button) : null;
      if (!button || !place) return;
      event.preventDefault();
      event.stopPropagation();
      const step = Number(button.getAttribute("data-pk-card-move"));
      if (!reorder(getPuck, place.blockId, place.field, place.index, place.index + step)) return;
      // Keyboard: the focus follows the card to its new place.
      const direction = String(step);
      window.setTimeout(() => {
        const moved = Array.from(frameDocument.querySelectorAll<HTMLElement>(`[data-pk-cards="${place.field}"] [data-pk-card="${place.index + step}"]`)).find(
          (card) => card.closest("[data-puck-component]")?.getAttribute("data-puck-component") === place.blockId,
        );
        const next = moved?.querySelector<HTMLButtonElement>(`[data-pk-card-move="${direction}"]:not(:disabled)`) ?? moved?.querySelector<HTMLButtonElement>("[data-pk-card-move]:not(:disabled)");
        next?.focus();
      }, 60);
    };

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      const grip = event.button === 0 && typeof target?.closest === "function" ? target.closest("[data-pk-card-grip]") : null;
      const place = grip ? placeOf(grip) : null;
      const view = frameDocument.defaultView;
      if (!place || !view) return;
      event.preventDefault();
      const cards = Array.from(place.list.querySelectorAll<HTMLElement>("[data-pk-card]")).filter((card) => card.closest("[data-pk-cards]") === place.list);
      let to = place.index;
      place.card.classList.add("is-moving");
      const onMove = (move: PointerEvent) => {
        let nearest = Infinity;
        for (const card of cards) {
          const rect = card.getBoundingClientRect();
          const distance = Math.hypot(move.clientX - (rect.left + rect.width / 2), move.clientY - (rect.top + rect.height / 2));
          if (distance < nearest) {
            nearest = distance;
            to = Number(card.getAttribute("data-pk-card"));
          }
        }
        cards.forEach((card) => card.classList.toggle("is-target", Number(card.getAttribute("data-pk-card")) === to && to !== place.index));
      };
      const onUp = () => {
        view.removeEventListener("pointermove", onMove);
        view.removeEventListener("pointerup", onUp);
        cards.forEach((card) => card.classList.remove("is-moving", "is-target"));
        reorder(getPuck, place.blockId, place.field, place.index, to);
      };
      view.addEventListener("pointermove", onMove);
      view.addEventListener("pointerup", onUp);
    };

    frameDocument.addEventListener("click", onClick, true);
    frameDocument.addEventListener("pointerdown", onPointerDown);
    return () => {
      frameDocument.removeEventListener("click", onClick, true);
      frameDocument.removeEventListener("pointerdown", onPointerDown);
    };
  }, [frameDocument, getPuck]);
}
