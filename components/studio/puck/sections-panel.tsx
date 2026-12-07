"use client";

import { blocksPlugin, createUsePuck, outlinePlugin, useGetPuck, type Plugin } from "@puckeditor/core";
import { ArrowDown, ArrowUp, GripVertical, LayoutList, Plus } from "lucide-react";
import { useState, type DragEvent, type KeyboardEvent } from "react";

/**
 * «Секции» — the page's sections in site order, top to bottom (owner request 2026-12-02).
 * The list is bound to the page: dragging a cell to another cell moves that section on the site, ↑/↓ move it by one,
 * a click opens its settings. Blocks inside a «Секция-контейнер» are listed under it, indented, and move within it.
 * It replaces Puck's «Структура» tab. New blocks come from «Блоки» (the palette).
 * Native HTML drag-and-drop, independent of Puck's canvas dnd-kit. Keyboard: ↑/↓ buttons, or Alt+↑/↓ on a cell.
 */

const usePuck = createUsePuck();
export const ROOT_ZONE = "root:default-zone";

type Row = { id: string; type: string; label: string; title: string; zones: Zone[] };
type Zone = { zone: string; rows: Row[] };
type DragState = { zone: string; index: number } | null;

type RawItem = { type: string; props?: Record<string, unknown> };

function isBlockList(value: unknown): value is RawItem[] {
  return Array.isArray(value) && value.length > 0 && value.every((item) => item && typeof item === "object" && typeof (item as RawItem).type === "string" && (item as RawItem).props);
}

function buildZone(zone: string, items: RawItem[], labelOf: (type: string) => string): Zone {
  return {
    zone,
    rows: items.map((item) => {
      const props = item.props ?? {};
      const id = String(props.id);
      const title = typeof props.title === "string" ? props.title : typeof props.label === "string" ? props.label : "";
      // Slots are stored inside props as arrays of blocks (docs/PUCK.md §4); each one is its own zone «id:prop».
      const zones = Object.entries(props)
        .filter((entry): entry is [string, RawItem[]] => isBlockList(entry[1]))
        .map(([prop, children]) => buildZone(`${id}:${prop}`, children, labelOf));
      return { id, type: item.type, label: labelOf(item.type), title, zones };
    }),
  };
}

function scrollCanvasTo(id: string) {
  const frame = document.querySelector<HTMLIFrameElement>(".puck-studio-editor iframe");
  const view = frame?.contentWindow;
  const target = Array.from(frame?.contentDocument?.querySelectorAll<HTMLElement>("[data-puck-component]") ?? []).find(
    (element) => element.getAttribute("data-puck-component") === id,
  );
  if (target && view) view.scrollTo({ top: target.getBoundingClientRect().top + view.scrollY - 16, behavior: "smooth" });
}

function ZoneList({ zone, depth, selectedId, drag, setDrag }: { zone: Zone; depth: number; selectedId: string; drag: DragState; setDrag: (next: DragState) => void }) {
  const getPuck = useGetPuck();
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const rows = zone.rows;
  const sameZone = drag?.zone === zone.zone;

  const open = (row: Row, index: number) => {
    getPuck().dispatch({ type: "setUi", ui: { itemSelector: { index, zone: zone.zone }, rightSideBarVisible: true } });
    window.setTimeout(() => scrollCanvasTo(row.id), 50);
  };

  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= rows.length) return;
    const puck = getPuck();
    puck.dispatch({ type: "reorder", sourceIndex: from, destinationIndex: to, destinationZone: zone.zone });
    puck.dispatch({ type: "setUi", ui: { itemSelector: { index: to, zone: zone.zone } } });
  };

  /** Cell under the pointer: the upper half of a cell takes its place, the lower half — the next one. */
  const cellFor = (event: DragEvent<HTMLElement>, index: number) => {
    const box = event.currentTarget.getBoundingClientRect();
    return event.clientY < box.top + box.height / 2 ? index : index + 1;
  };

  const finish = () => {
    setDrag(null);
    setDropIndex(null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    move(index, index + (event.key === "ArrowUp" ? -1 : 1));
  };

  return (
    <ol
      className={"puck-sections-grid" + (sameZone ? " is-dragging" : "") + (depth ? " is-nested" : "")}
      onDragOver={(event) => sameZone && event.preventDefault()}
      onDrop={(event) => {
        if (!sameZone || !drag) return;
        event.preventDefault();
        event.stopPropagation();
        // Removing the dragged cell shifts the cells below it up by one.
        if (dropIndex !== null) move(drag.index, dropIndex > drag.index ? dropIndex - 1 : dropIndex);
        finish();
      }}
    >
      {rows.map((row, index) => (
        <li key={row.id} className="puck-sections-item">
          <div
            className={
              "puck-sections-cell" +
              (sameZone && index === drag?.index ? " is-source" : "") +
              (sameZone && dropIndex === index ? " drop-before" : "") +
              (sameZone && dropIndex === index + 1 && index === rows.length - 1 ? " drop-after" : "")
            }
            draggable
            onDragStart={(event) => {
              event.stopPropagation();
              event.dataTransfer.setData("text/plain", row.label);
              event.dataTransfer.effectAllowed = "move";
              setDrag({ zone: zone.zone, index });
            }}
            onDragOver={(event) => {
              if (!sameZone) return;
              event.preventDefault();
              event.stopPropagation();
              event.dataTransfer.dropEffect = "move";
              setDropIndex(cellFor(event, index));
            }}
            onDragEnd={finish}
          >
            <button
              type="button"
              className={"puck-sections-open" + (row.id === selectedId ? " is-selected" : "")}
              onClick={() => open(row, index)}
              onKeyDown={(event) => onKeyDown(event, index)}
              aria-current={row.id === selectedId ? "true" : undefined}
              title="Открыть настройки"
            >
              <b>{String(index + 1).padStart(2, "0")}</b>
              <span>
                <strong>{row.label}</strong>
                {row.title ? <small>{row.title}</small> : null}
              </span>
            </button>
            <span className="puck-sections-moves">
              <button type="button" onClick={() => move(index, index - 1)} disabled={index === 0} aria-label={`${row.label}: выше`} title="Выше">
                <ArrowUp size={14} aria-hidden="true" />
              </button>
              <button type="button" onClick={() => move(index, index + 1)} disabled={index === rows.length - 1} aria-label={`${row.label}: ниже`} title="Ниже">
                <ArrowDown size={14} aria-hidden="true" />
              </button>
            </span>
            <span className="puck-sections-grip" title="Потяните, чтобы переставить" aria-hidden="true">
              <GripVertical size={16} />
            </span>
          </div>
          {row.zones.map((child) => (
            <ZoneList key={child.zone} zone={child} depth={depth + 1} selectedId={selectedId} drag={drag} setDrag={setDrag} />
          ))}
        </li>
      ))}
    </ol>
  );
}

function SectionsPanel() {
  const getPuck = useGetPuck();
  // A string key keeps the selector stable (a tree built in a selector would re-render forever).
  const treeKey = usePuck((puck) =>
    JSON.stringify(buildZone(ROOT_ZONE, puck.appState.data.content as RawItem[], (type) => puck.config.components[type]?.label ?? type)),
  );
  const tree = JSON.parse(treeKey) as Zone;
  const selectedId = usePuck((puck) => (puck.selectedItem ? String(puck.selectedItem.props.id) : ""));
  const [drag, setDrag] = useState<DragState>(null);

  return (
    <div className="puck-sections">
      <p className="puck-sections-hint">Порядок как на сайте, сверху вниз. Перетащите ячейку или нажмите ↑/↓ — секция переместится на странице. Клик — настройки.</p>
      <ZoneList zone={tree} depth={0} selectedId={selectedId} drag={drag} setDrag={setDrag} />
      <button type="button" className="puck-sections-add" onClick={() => getPuck().dispatch({ type: "setUi", ui: { plugin: { current: "blocks" } } })}>
        <Plus size={15} aria-hidden="true" /> Добавить блок
      </button>
    </div>
  );
}

/**
 * Left rail: «Секции» first, then Puck's «Блоки». Puck always adds its own «Блоки» and «Структура»; a plugin with the
 * same name replaces it. «Структура» duplicates «Секции», so it is re-added with Puck's internal `mobileOnly` flag
 * (read by Puck 0.23 when it builds the rail, not in the public type): hidden on desktop. Recheck after a Puck update.
 */
export function editorPlugins(labels: { blocks: string; outline: string }): Plugin[] {
  const outline: Plugin & { mobileOnly: boolean } = { ...outlinePlugin({ label: labels.outline }), mobileOnly: true };
  return [
    { name: "sections", label: "Секции", icon: <LayoutList size={20} />, render: () => <SectionsPanel /> },
    blocksPlugin({ label: labels.blocks }),
    outline,
  ];
}
