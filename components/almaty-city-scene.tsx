"use client";

import { useEffect, useRef, useState } from "react";
import { preload } from "react-dom";
import type { Controls } from "@/components/almaty-city/start";
import { MODEL_URL, STOPS } from "@/components/almaty-city/stops";

/**
 * 3D maquette of Almaty on a slowly turning base (404 page; reusable).
 * Data: `public/models/almaty-city.bin.gz`, built from OpenStreetMap and Terrain Tiles by
 * `npm run model:almaty` (docs/3d/almaty-model.md). The true-scale centre (old town, Republic square, Esentai,
 * Sunkar, Kok-Tobe) and a compressed ring with the mountains and Medeu.
 *
 * The camera circles the maquette; dragging turns it by hand. The stop buttons and the pins over the city fly the
 * camera to a landmark and circle it there — at the size of the whole city the modelled shapes are only a few pixels.
 *
 * Comfort and performance: the model is built in short slices and appears when it is ready (the page text does not
 * wait for it); ≤ 30 fps; stops off screen and in a hidden tab; `prefers-reduced-motion` → no turning and no flights
 * (the view jumps); shadows are drawn once; colours follow the site theme; leaving the page stops the building and
 * disposes everything; without WebGL or the data file the page simply shows its text.
 *
 * Loading: the markup is rendered at once; Three.js and the scene (almaty-city/start.ts) are fetched only when this
 * component is on screen, in parallel with the model file — never with the other pages of the site.
 */

export function AlmatyCityScene() {
  // The file is asked for together with the scripts, not after them.
  preload(MODEL_URL, { as: "fetch", crossOrigin: "anonymous" });
  const hostRef = useRef<HTMLDivElement>(null);
  const curtainRef = useRef<HTMLSpanElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const controlsRef = useRef<Controls | null>(null);
  const [stops, setStops] = useState<string[] | null>(null);
  const [focus, setFocus] = useState<string | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    const label = labelRef.current;
    if (!host || !label) return;

    let cancelled = false;
    let stopScene: (() => void) | undefined;
    import("@/components/almaty-city/start")
      .then(({ startCityScene }) => {
        if (cancelled) return;
        stopScene = startCityScene({ host, label, curtain: () => curtainRef.current, controlsRef, setStops, setFocus });
      })
      .catch(() => host.classList.add("is-failed")); // the 3D code did not load: the text of the page is enough
    return () => {
      cancelled = true;
      stopScene?.();
    };
  }, []);

  return (
    <>
      <div
        ref={hostRef}
        className="not-found-scene"
        role="img"
        aria-label="3D-модель Алматы по данным OpenStreetMap: старый город, площадь Республики, Кок-Тюбе, Esentai, трамплины «Сункар», Медеу и горы Заилийского Алатау"
      >
        <p className="not-found-wait" aria-hidden="true">Собираем город…</p>
        <div ref={labelRef} className="not-found-pin" aria-hidden="true" hidden />
        <div className="not-found-curtain" aria-hidden="true"><span ref={curtainRef} /></div>
      </div>
      {/* Hidden until the model is ready, but in its place from the start. */}
      <div className={stops ? "not-found-tour is-ready" : "not-found-tour"} role="group" aria-label="Показать на модели">
        <button type="button" aria-pressed={focus === null} onClick={() => controlsRef.current?.flyTo(null)}>
          Весь город
        </button>
        {STOPS.filter((item) => !stops || stops.includes(item.id)).map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={focus === id}
            onClick={() => controlsRef.current?.flyTo(id)}
            onPointerEnter={() => controlsRef.current?.highlight(id)}
            onPointerLeave={() => controlsRef.current?.highlight(null)}
            onFocus={() => controlsRef.current?.highlight(id)}
            onBlur={() => controlsRef.current?.highlight(null)}
          >
            {label}
          </button>
        ))}
      </div>
    </>
  );
}
