"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { ArrowRight, ArrowDownRight, Crosshair, ScanLine } from "lucide-react";
import type { TerrainViewMode } from "@/components/geo-scan-scene";
import { LazyGeoScanScene } from "@/components/geo-scan-scene-lazy";
import { HERO_META_DEFAULT, type HeroMetaItem, type HeroVisual } from "@/components/hero-settings";

export type HeroProps = {
  eyebrow?: string;
  title?: string;
  accentTitle?: string;
  lead?: string;
  primaryLabel?: string;
  primaryHref?: string;
  secondaryLabel?: string;
  secondaryHref?: string;
  /** «Ключевые характеристики» under the buttons; an empty list hides them. */
  metaItems?: HeroMetaItem[];
  /** The 3D terrain on the right, or the text alone across the width. */
  visual?: HeroVisual;
  /** The mode the 3D terrain starts in. */
  sceneMode?: TerrainViewMode;
  /** The labels on the 3D terrain: the region at the top, the coordinates at the bottom left. */
  sceneLabel?: string;
  sceneCoordinates?: string;
};


type TerrainSource = "loading" | "dem" | "synthetic";

export function Hero({
  eyebrow = "GEOSPATIAL / ENGINEERING / 2026",
  title = "Точная геодезия",
  accentTitle = "для реальных задач.",
  lead = "Съёмка, 3D, LiDAR, GNSS и готовые данные для строительства, проектирования и контроля.",
  primaryLabel = "Рассчитать стоимость",
  primaryHref = "/calculator",
  secondaryLabel = "Все услуги",
  secondaryHref = "/services",
  metaItems = HERO_META_DEFAULT,
  visual = "terrain",
  sceneMode = "hybrid",
  sceneLabel = "TIAN SHAN / ALMATY REGION",
  sceneCoordinates = "43.10° N / 77.00° E",
}: HeroProps = {}) {
  const meta = metaItems.filter((item) => item.title.trim() || item.text.trim());
  const [terrainSource, setTerrainSource] = useState<TerrainSource>("loading");
  const [viewMode, setViewMode] = useState<TerrainViewMode>("hybrid");
  const onTerrainSourceChange = useCallback((source: "dem" | "synthetic") => {
    setTerrainSource(source);
  }, []);

  const sourceLabel = terrainSource === "dem"
    ? "OPEN ELEVATION / DTM"
    : terrainSource === "synthetic"
      ? "PROCEDURAL SIMULATION"
      : "LOADING ELEVATION DATA";

  return (
    <section className={"hero" + (visual === "none" ? " hero-text-only" : "")}>
      <div className="hero-copy">
        <p className="eyebrow" data-enter="" style={{ "--enter-delay": "0s" } as React.CSSProperties}>
          {eyebrow}
        </p>
        <h1
          data-enter="" style={{ "--enter-delay": "0.05s" } as React.CSSProperties}
        >
          {title}
          {accentTitle ? <>{" "}<br /><span>{accentTitle}</span></> : null}
        </h1>
        <p className="hero-lead" data-enter="" style={{ "--enter-delay": "0.15s" } as React.CSSProperties}>
          {lead}
        </p>
        <div className="hero-actions" data-enter="" style={{ "--enter-delay": "0.24s" } as React.CSSProperties}>
          {/* An empty label hides its button. */}
          {primaryLabel ? <Link className="button button-dark" href={primaryHref}>{primaryLabel} <ArrowRight size={18} /></Link> : null}
          {secondaryLabel ? <Link className="button button-ghost" href={secondaryHref}>{secondaryLabel} <ArrowDownRight size={18} /></Link> : null}
        </div>
        {meta.length ? (
          <div className="hero-meta" data-enter="" style={{ "--enter-delay": "0.34s", "--hero-meta-count": meta.length } as React.CSSProperties} role="group" aria-label="Ключевые характеристики">
            {meta.map((item, index) => <div key={index}><strong>{item.title}</strong><span>{item.text}</span></div>)}
          </div>
        ) : null}
      </div>

      {visual === "none" ? null : (
      <div className="hero-visual">
        <div className="geo-scene-frame">
          <LazyGeoScanScene onSourceChange={onTerrainSourceChange} onViewModeChange={setViewMode} initialMode={sceneMode} />
          <div className="geo-vignette" />
          <div className="geo-crosshair"><span /><span /></div>

          <div className="geo-hud hud-top" data-enter="" style={{ "--enter-delay": "0.55s" } as React.CSSProperties}>
            <span><i className="status-dot" /> {sceneLabel}</span>
            <b>{terrainSource === "dem" ? "OPEN DEM" : terrainSource === "synthetic" ? "SIMULATION" : "LOADING DEM"}</b>
          </div>

          <div className="geo-hud hud-left" data-enter="" style={{ "--enter-delay": "0.68s" } as React.CSSProperties}>
            <span>TERRAIN MODEL</span>
            <strong>DTM / 3D</strong>
            <small>{terrainSource === "dem" ? "OPEN ELEVATION GRID" : "SHADED RELIEF PREVIEW"}</small>
          </div>

          <div className="geo-hud hud-right" data-enter="" style={{ "--enter-delay": "0.76s" } as React.CSSProperties}>
            <span>RENDER MODE</span>
            <strong>{viewMode === "surface" ? "HILLSHADE" : viewMode === "cloud" ? "POINT CLOUD" : "HYBRID DTM"}</strong>
            <small>{viewMode === "surface" ? "HEIGHT + SURFACE NORMALS" : viewMode === "cloud" ? "ELEVATION SAMPLE CLOUD" : "SURFACE + POINT RETURNS"}</small>
          </div>

          <div className="geo-chip chip-bottom-left" data-enter="" style={{ "--enter-delay": "0.84s" } as React.CSSProperties}>
            <Crosshair size={13} />
            <span>{sceneCoordinates}</span>
          </div>

          <div className="geo-chip chip-bottom-right" title={sourceLabel} data-enter="" style={{ "--enter-delay": "0.9s" } as React.CSSProperties}>
            <ScanLine size={13} />
            <span>{terrainSource === "dem" ? "OPEN DEM / Z13" : terrainSource === "synthetic" ? "FALLBACK / SIM" : "DETECTING SOURCE"}</span>
          </div>
        </div>
      </div>
      )}
    </section>
  );
}
