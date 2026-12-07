"use client";

import { ActionBar, createUsePuck, useGetPuck, type Overrides } from "@puckeditor/core";
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  ArrowDown,
  ArrowUp,
  BringToFront,
  GripVertical,
  SendToBack,
} from "lucide-react";
import { useEffect, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { useCardReorder } from "@/components/studio/puck/card-reorder";
import { useCanvasFileDrop } from "@/components/studio/puck/canvas-drop";
import { alignFreeGroup, useFreeDrag } from "@/components/studio/puck/free-drag";
import { useFreeGroup } from "@/components/studio/puck/free-group";
import { isFreeElement } from "@/components/studio/puck/free-layout";
import { DrawerItem } from "@/components/studio/puck/drawer-item";

/**
 * Select vs drag on the Puck canvas (debug list items 1 and 33).
 *
 * Puck 0.23 makes the whole block draggable: a press longer than 200 ms or a 5 px jitter starts a drag, so a
 * click often moves the block instead of selecting it. Here a click on a block only selects it; a block moves
 * by the grip handle in its action bar, by «Выше/Ниже», or by dragging in «Структура».
 *
 * How: dnd-kit skips a pointerdown that already carries `event.sensor` (`isCapturedBySensor`). A capture
 * listener on the canvas document marks every real pointerdown that way, so Puck's click-to-select and inline
 * text editing still work (nothing is stopped or prevented). The grip handle re-sends its pointerdown to the
 * block element as an unmarked synthetic event, which starts Puck's normal drag. If a Puck update changes this
 * mechanism, the canvas falls back to Puck's own behaviour — nothing breaks (docs/PUCK.md §14.10).
 */

const DRAG_ATTRIBUTE = "data-malaya-drag";
const usePuck = createUsePuck();

function markAsHandled(event: PointerEvent) {
  if (!event.isTrusted || "sensor" in event) return;
  Object.defineProperty(event, "sensor", { value: null, writable: true, configurable: true });
}

/** `iframe` override: click-selects-only rule and file drop-in (canvas-drop.tsx) inside the canvas document. */
export function CanvasFrame({ children, document: frameDocument }: { children: ReactNode; document?: Document }) {
  useEffect(() => {
    if (!frameDocument) return;
    frameDocument.addEventListener("pointerdown", markAsHandled, { capture: true });
    return () => frameDocument.removeEventListener("pointerdown", markAsHandled, { capture: true });
  }, [frameDocument]);
  const { status, over, dismiss } = useCanvasFileDrop(frameDocument);
  useFreeDrag(frameDocument);
  useCardReorder(frameDocument);
  return (
    <>
      {children}
      {over ? <div className="puck-drop-hint" aria-hidden="true">Отпустите файл: картинка станет блоком «Изображение», видео и документы — кнопкой-ссылкой</div> : null}
      {status ? (
        <div className={"puck-drop-status " + status.tone} role={status.tone === "error" ? "alert" : "status"}>
          <span>{status.text}</span>
          {status.tone !== "busy" ? <button type="button" onClick={dismiss} aria-label="Закрыть сообщение">×</button> : null}
        </div>
      ) : null}
    </>
  );
}

function startDrag(event: ReactPointerEvent<HTMLButtonElement>, id: string) {
  if (event.button !== 0) return;
  const owner = event.currentTarget.ownerDocument;
  const block = Array.from(owner.querySelectorAll<HTMLElement>("[data-puck-dnd]")).find((node) => node.getAttribute("data-puck-dnd") === id);
  if (!block) return;
  event.preventDefault();
  event.stopPropagation();
  const view = owner.defaultView ?? window;
  block.dispatchEvent(
    new view.PointerEvent("pointerdown", {
      bubbles: true,
      cancelable: true,
      composed: true,
      isPrimary: true,
      button: 0,
      buttons: 1,
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      clientX: event.clientX,
      clientY: event.clientY,
      screenX: event.screenX,
      screenY: event.screenY,
    }),
  );
}

/** `actionBar` override: Puck's bar plus a drag handle and move up/down for the selected block. */
export function BlockActionBar({ label, children, parentAction }: { label?: string; children: ReactNode; parentAction: ReactNode }) {
  // Primitive selectors only: an object built inside a selector is new on every call and re-renders forever.
  const id = usePuck((puck) => (puck.selectedItem ? String(puck.selectedItem.props.id) : ""));
  const index = usePuck((puck) => puck.appState.ui.itemSelector?.index ?? -1);
  const zone = usePuck((puck) => puck.appState.ui.itemSelector?.zone ?? "root:default-zone");
  const canDrag = usePuck((puck) => (puck.selectedItem ? puck.getPermissions({ item: puck.selectedItem }).drag !== false : false));
  const hasNext = usePuck((puck) => {
    const selector = puck.appState.ui.itemSelector;
    return selector ? Boolean(puck.getItemBySelector({ index: selector.index + 1, zone: selector.zone ?? "root:default-zone" })) : false;
  });
  const dispatch = usePuck((puck) => puck.dispatch);
  const type = usePuck((puck) => puck.selectedItem?.type ?? "");
  const selected = id && index >= 0 ? { id, index, zone, canDrag, hasNext } : null;
  // Free-layout elements: the order inside the section is the paint order, so «Выше/Ниже» become layers.
  const isFree = isFreeElement(type);
  const group = useFreeGroup();
  const getPuck = useGetPuck();
  const inGroup = isFree && group.includes(id);

  const move = (offset: -1 | 1) => {
    if (!selected) return;
    const destinationIndex = selected.index + offset;
    dispatch({ type: "reorder", sourceIndex: selected.index, destinationIndex, destinationZone: selected.zone });
    dispatch({ type: "setUi", ui: { itemSelector: { index: destinationIndex, zone: selected.zone } } });
  };

  return (
    <ActionBar>
      <ActionBar.Group>
        {selected?.canDrag ? (
          <button
            type="button"
            className="puck-drag-handle"
            {...{ [DRAG_ATTRIBUTE]: "" }}
            aria-label="Перетащить блок"
            title="Потяните, чтобы перенести блок"
            onPointerDown={(event) => startDrag(event, selected.id)}
          >
            <GripVertical size={16} aria-hidden="true" />
          </button>
        ) : null}
        {parentAction}
        {inGroup ? <ActionBar.Label label={`Выбрано: ${group.length}`} /> : label ? <ActionBar.Label label={label} /> : null}
      </ActionBar.Group>
      <ActionBar.Group>
        {selected?.canDrag ? (
          <>
            <ActionBar.Action label="Выше" onClick={() => move(-1)} disabled={selected.index === 0}>
              <ArrowUp size={16} aria-hidden="true" />
            </ActionBar.Action>
            <ActionBar.Action label="Ниже" onClick={() => move(1)} disabled={!selected.hasNext}>
              <ArrowDown size={16} aria-hidden="true" />
            </ActionBar.Action>
          </>
        ) : null}
        {inGroup ? (
          <>
            <ActionBar.Action label="По левому краю" onClick={() => alignFreeGroup(getPuck, "left")}><AlignStartVertical size={16} aria-hidden="true" /></ActionBar.Action>
            <ActionBar.Action label="По центру по горизонтали" onClick={() => alignFreeGroup(getPuck, "hcenter")}><AlignCenterVertical size={16} aria-hidden="true" /></ActionBar.Action>
            <ActionBar.Action label="По правому краю" onClick={() => alignFreeGroup(getPuck, "right")}><AlignEndVertical size={16} aria-hidden="true" /></ActionBar.Action>
            <ActionBar.Action label="По верхнему краю" onClick={() => alignFreeGroup(getPuck, "top")}><AlignStartHorizontal size={16} aria-hidden="true" /></ActionBar.Action>
            <ActionBar.Action label="По центру по вертикали" onClick={() => alignFreeGroup(getPuck, "vcenter")}><AlignCenterHorizontal size={16} aria-hidden="true" /></ActionBar.Action>
            <ActionBar.Action label="По нижнему краю" onClick={() => alignFreeGroup(getPuck, "bottom")}><AlignEndHorizontal size={16} aria-hidden="true" /></ActionBar.Action>
            {group.length > 2 ? (
              <>
                <ActionBar.Action label="Распределить по горизонтали" onClick={() => alignFreeGroup(getPuck, "hspace")}><AlignHorizontalSpaceAround size={16} aria-hidden="true" /></ActionBar.Action>
                <ActionBar.Action label="Распределить по вертикали" onClick={() => alignFreeGroup(getPuck, "vspace")}><AlignVerticalSpaceAround size={16} aria-hidden="true" /></ActionBar.Action>
              </>
            ) : null}
          </>
        ) : null}
        {selected && isFree && !inGroup ? (
          <>
            <ActionBar.Action label="Слой выше" onClick={() => move(1)} disabled={!selected.hasNext}>
              <BringToFront size={16} aria-hidden="true" />
            </ActionBar.Action>
            <ActionBar.Action label="Слой ниже" onClick={() => move(-1)} disabled={selected.index === 0}>
              <SendToBack size={16} aria-hidden="true" />
            </ActionBar.Action>
          </>
        ) : null}
        {children}
      </ActionBar.Group>
    </ActionBar>
  );
}

export const canvasOverrides: Partial<Overrides> = {
  iframe: CanvasFrame,
  actionBar: BlockActionBar,
  drawerItem: DrawerItem,
};
