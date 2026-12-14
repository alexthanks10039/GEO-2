"use client";

import Link from "next/link";
import { ArrowRight, Crosshair, Database, Grid3X3, Layers3, Search, ScanLine, X } from "lucide-react";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { LazyGeoScanScene } from "@/components/geo-scan-scene-lazy";
import { LazyMount } from "@/components/lazy-mount";
import { defaultGeoRecords, type GeoRecord } from "@/lib/geo-records";
import { CardTools } from "@/components/studio/puck/card-tools";

export type { GeoRecord };
import { isExternal, safeHref } from "@/components/studio/puck/links";

const filters = [
  { key: "points", label: "POINTS", icon: Database },
  { key: "grid", label: "GRID", icon: Grid3X3 },
  { key: "scan", label: "SCAN", icon: ScanLine },
] as const;

type TerrainSource = "loading" | "dem" | "synthetic";

export type GeospatialIndexProps = {
  /** Text props may be React nodes: the Puck canvas wraps inline-editable values. */
  eyebrow?: ReactNode;
  title?: ReactNode;
  lead?: ReactNode;
  records?: GeoRecord[];
  /** In the page editor: each data set gets «earlier / later» buttons (debug list 33). */
  editing?: boolean;
  primaryLabel?: ReactNode;
  primaryHref?: string;
  secondaryLabel?: ReactNode;
  secondaryHref?: string;
};

function ActionLink({ href, className, children }: { href: string; className: string; children: ReactNode }) {
  return isExternal(href)
    ? <a className={className} href={href} target="_blank" rel="noopener noreferrer">{children}</a>
    : <Link className={className} href={href}>{children}</Link>;
}

export function GeospatialIndex({
  eyebrow = "GEOSPATIAL DATA / INDEX",
  title = "Участок читается как массив пространственных данных.",
  lead = "Переключайте слои рельефа, просматривайте демонстрационные наборы и выбирайте объект. Текущая поверхность показывает открытые высотные данные района Тянь-Шаня, если источник доступен.",
  records: recordsProp,
  editing = false,
  primaryLabel = "Рассчитать по объекту",
  primaryHref = "/calculator",
  secondaryLabel = "Как читаются геоданные",
  secondaryHref = "/knowledge",
}: GeospatialIndexProps = {}) {
  const records = recordsProp?.length ? recordsProp : defaultGeoRecords;
  const [query, setQuery] = useState("");
  // Selection by position: editors may give two datasets the same code (CMS-free Puck data), ids are not unique.
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [layers, setLayers] = useState({ points: true, grid: true, scan: true });
  const [terrainSource, setTerrainSource] = useState<TerrainSource>("loading");
  const onTerrainSourceChange = useCallback((source: "dem" | "synthetic") => {
    setTerrainSource(source);
  }, []);

  const result = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return records;
    return records.filter((item) => (item.id + " " + item.name + " " + item.type + " " + item.note + " " + item.coordinates).toLowerCase().includes(q));
  }, [query, records]);

  const selected = records[selectedIndex] ?? records[0];

  const toggleLayer = (key: keyof typeof layers) => {
    setLayers((current) => ({ ...current, [key]: !current[key] }));
  };

  const selectRecord = (item: GeoRecord) => {
    setSelectedIndex(Math.max(0, records.indexOf(item)));
    setQuery("");
  };

  const sourceLabel = terrainSource === "dem"
    ? "OPEN DEM"
    : terrainSource === "synthetic"
      ? "SIMULATION"
      : "LOADING";

  return (
    <div className="geo-index">
      <div className="geo-index-copy">
        <div className="geo-index-kicker">
          <p className="eyebrow">{eyebrow}</p>
          <span className="geo-index-status"><i /> DEMO INDEX</span>
        </div>

        <h2>{title}</h2>
        <p className="geo-index-lead">{lead}</p>

        <div className="geo-index-controls">
          <label className="geo-index-search">
            <Search size={17} aria-hidden="true" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Найти участок, тип или координаты..."
              aria-label="Поиск геоданных"
            />
            {query && (
              <button type="button" aria-label="Очистить поиск" onClick={() => setQuery("")}>
                <X size={15} />
              </button>
            )}
          </label>

          <div className="geo-index-filters" role="group" aria-label="Слои визуализации">
            {filters.map(({ key, label, icon: Icon }) => {
              const active = layers[key];
              return (
                <button
                  key={key}
                  type="button"
                  className={active ? "geo-filter active" : "geo-filter"}
                  aria-pressed={active}
                  onClick={() => toggleLayer(key)}
                >
                  <Icon size={14} />
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="geo-records">
          <div className="geo-records-head">
            <span><Layers3 size={14} /> DATASETS</span>
            <b>{result.length.toString().padStart(2, "0")}</b>
          </div>

          {result.length ? (
            <div className="geo-record-list" data-pk-cards={editing ? "records" : undefined}>
              {result.map((item) => {
                const active = item === selected;
                const index = records.indexOf(item);
                const button = (
                  <button
                    type="button"
                    className={active ? "geo-record active" : "geo-record"}
                    key={index}
                    onClick={() => selectRecord(item)}
                  >
                    <span className="geo-record-id">{item.id}</span>
                    <span className="geo-record-main">
                      <strong>{item.name}</strong>
                      <small>{item.type} · {item.points} pts</small>
                    </span>
                    <ArrowRight size={15} />
                  </button>
                );
                // The buttons cannot go inside the record's own button: a wrapper holds both.
                return editing ? (
                  <div className="pk-card" data-pk-card={index} key={index}>{button}<CardTools index={index} count={records.length} /></div>
                ) : button;
              })}
            </div>
          ) : (
            <div className="geo-empty">Ничего не найдено. Попробуйте другой запрос.</div>
          )}
        </div>

        <div className="geo-selected">
          <div className="geo-selected-top">
            <span>SELECTED / {selected.id}</span>
            <span className="geo-quality"><i /> SAMPLE {selected.coverage}</span>
          </div>
          <strong>{selected.name}</strong>
          <p>{selected.note}</p>
          <div className="geo-selected-meta">
            <span><Crosshair size={13} /> {selected.coordinates}</span>
            <span><Database size={13} /> {selected.points} POINTS</span>
          </div>
        </div>

        <div className="geo-index-actions">
          <ActionLink className="button button-light" href={safeHref(primaryHref, "/calculator")}>{primaryLabel} <ArrowRight size={16} /></ActionLink>
          {secondaryLabel ? <ActionLink className="text-link" href={safeHref(secondaryHref, "/knowledge")}>{secondaryLabel} <ArrowRight size={15} /></ActionLink> : null}
        </div>
      </div>

      <div className="geo-index-visual">
        <LazyMount><LazyGeoScanScene variant="index" layers={layers} focusIndex={Math.max(0, records.indexOf(selected))} onSourceChange={onTerrainSourceChange} /></LazyMount>
        <div className="photo-hud photo-hud-top">
          <span><i /> TIAN SHAN / RELIEF MODEL</span>
          <b>{sourceLabel}</b>
        </div>
        <div className="geo-index-axis">{selected.coordinates} · Z {selected.elevation}</div>
        <div className="photo-hud photo-hud-bottom">
          <span>ACTIVE LAYERS</span>
          <strong>{[layers.points, layers.grid, layers.scan].filter(Boolean).length}/3</strong>
          <small>POINT CLOUD / CONTOURS / SCAN</small>
        </div>
      </div>
    </div>
  );
}
