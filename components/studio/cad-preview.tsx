"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { CadSceneView, type CadSceneControls } from "@/components/cad-scene-view";
import { MOTION_404, MOTION_CASE, type AssemblyOrder, type Bezier, type MotionParams, type ReducedMotion } from "@/components/cad-scene/motion";
import { DEFAULT_LOOKS, type LayerLook } from "@/components/cad-scene/scene";
import {
  CURVE_LIMITS,
  DEFAULT_LOOK,
  LOOK_LIMITS,
  MOTION_LIMITS,
  readMotion,
  readSettings,
  settingsChanges,
  type CadSceneLook,
  type Range as Limits,
} from "@/components/cad-scene/settings";
import type { CadModel } from "@/lib/cad-model/format";
import "@/components/studio/cad-preview.css";

/**
 * /studio/cad-preview — the 404 page's motion on a CAD model, alone (components/cad-scene). Every number of the motion
 * and of the scene is on the panel; the settings are kept in this browser and can be copied as JSON into the code.
 * Rendered in the browser only (cad-preview-loader.tsx): it starts from the settings saved there.
 */

type ModelEntry = { name: string; title: string; sourceUnits: string };
type Saved = { model: string; motion: MotionParams; look: CadSceneLook };

// v2: the assembly became stage by stage, and `rise` became the height beams come down from. What an editor changed under
// v1 (over the 404 page's numbers) is carried over once, all but `rise`, and v1 is removed.
const STORAGE_KEY = "malaya-cad-preview-v2";
const STORAGE_V1 = "malaya-cad-preview-v1";
/** A slider's ends from the settings' ranges (components/cad-scene/settings.ts). */
const span = ([min, max]: Limits) => ({ min, max });

const CURVES: Array<{ label: string; value: Bezier }> = [
  { label: "Шторка 404 (.62, 0, .18, 1)", value: [0.62, 0, 0.18, 1] },
  { label: "Появление 404 (.2, .8, .2, 1)", value: [0.2, 0.8, 0.2, 1] },
  { label: "Плавно (ease-in-out)", value: [0.42, 0, 0.58, 1] },
  { label: "Замедление (ease-out)", value: [0, 0, 0.58, 1] },
  { label: "Равномерно", value: [0, 0, 1, 1] },
];
const ORDERS: Array<{ value: AssemblyOrder; label: string }> = [
  { value: "layers", label: "Как на стройке: вдоль здания, балки по ярусам" },
  { value: "height", label: "Внутри этапа — снизу вверх" },
  { value: "centre", label: "Внутри этапа — от центра к краям" },
  { value: "scatter", label: "Внутри этапа — вперемешку" },
];

/** The last visit's settings in this browser, checked field by field (an old or edited entry cannot break the scene). */
function readSaved(): Saved | null {
  try {
    const parse = (key: string): unknown => {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    };
    const modelOf = (value: unknown) => (typeof value === "object" && value !== null && "model" in value && typeof value.model === "string" ? value.model : "");
    const saved = parse(STORAGE_KEY);
    const old = parse(STORAGE_V1);
    let settings = readSettings(saved, { motion: MOTION_CASE, look: DEFAULT_LOOK });
    const before = readSettings(old);
    if (before) {
      const own = settingsChanges(before, { motion: MOTION_404, look: DEFAULT_LOOK }, ["assembly.rise"]);
      settings = readSettings(own, settings ?? { motion: MOTION_CASE, look: DEFAULT_LOOK });
      window.localStorage.removeItem(STORAGE_V1);
    }
    if (!settings) return null;
    return { ...settings, model: modelOf(saved) || modelOf(old) };
  } catch {
    return null;
  }
}

// ---------- controls ----------

function Group({ title, open, children }: { title: string; open?: boolean; children: ReactNode }) {
  return (
    <details className="cadp-group" open={open}>
      <summary>{title}</summary>
      <div className="cadp-fields">{children}</div>
    </details>
  );
}

function Range({ label, value, min, max, step, unit, onChange }: { label: string; value: number; min: number; max: number; step: number; unit?: string; onChange: (value: number) => void }) {
  return (
    <label className="cadp-row">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} />
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value) || 0)}
        // Typed past an end: back to the end when the field is left.
        onBlur={() => (value < min || value > max ? onChange(Math.min(max, Math.max(min, value))) : undefined)}
        aria-label={`${label}${unit ? `, ${unit}` : ""}`}
      />
      {unit ? <small>{unit}</small> : <small />}
    </label>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="cadp-check">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  );
}

function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Array<{ value: T; label: string }>; onChange: (value: T) => void }) {
  return (
    <label className="cadp-select">
      <span>{label}</span>
      <select
        value={value}
        onChange={(event) => {
          const picked = options.find((option) => option.value === event.target.value);
          if (picked) onChange(picked.value);
        }}
      >
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  );
}

function Curve({ label, value, onChange }: { label: string; value: Bezier; onChange: (value: Bezier) => void }) {
  const preset = CURVES.findIndex((curve) => curve.value.every((part, index) => part === value[index]));
  return (
    <div className="cadp-curve">
      <span>{label}</span>
      <select value={preset} onChange={(event) => Number(event.target.value) >= 0 && onChange(CURVES[Number(event.target.value)].value)} aria-label={`${label}: готовая кривая`}>
        <option value={-1}>Своя кривая</option>
        {CURVES.map((curve, index) => <option key={curve.label} value={index}>{curve.label}</option>)}
      </select>
      <div>
        {value.map((part, index) => (
          <input
            key={index}
            type="number"
            step={0.01}
            min={(index % 2 === 0 ? CURVE_LIMITS.x : CURVE_LIMITS.y)[0]}
            max={(index % 2 === 0 ? CURVE_LIMITS.x : CURVE_LIMITS.y)[1]}
            value={part}
            aria-label={`${label}: ${["x1", "y1", "x2", "y2"][index]}`}
            onChange={(event) => {
              const next: [number, number, number, number] = [value[0], value[1], value[2], value[3]];
              next[index] = Number(event.target.value) || 0;
              onChange(next);
            }}
          />
        ))}
      </div>
    </div>
  );
}

// ---------- what the scene reports many times a second ----------

type IntroState = { curtain: number; build: number; done: boolean };
type Live = { hovered: string; intro: IntroState };

/**
 * The part under the pointer and the assembly's progress come from the scene up to ten times a second. Kept out of the
 * page's state: in it, each report re-rendered the whole panel (fifty controls), and the turning scene jerked while
 * the pointer moved over it. Only the two small readers below re-render.
 */
function createLive() {
  let state: Live = { hovered: "", intro: { curtain: 0, build: 0, done: false } };
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set: (patch: Partial<Live>) => {
      state = { ...state, ...patch };
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
type LiveStore = ReturnType<typeof createLive>;
const useLive = (live: LiveStore) => useSyncExternalStore(live.subscribe, live.get, live.get);

function LiveStatus({ live, ready }: { live: LiveStore; ready: boolean }) {
  const { intro, hovered } = useLive(live);
  return (
    <>
      {!intro.done && ready ? ` · сборка ${Math.round(intro.build * 100)} %` : ""}
      {hovered ? ` · ${hovered}` : ""}
    </>
  );
}

function BuildScrub({ live, scrub, onScrub }: { live: LiveStore; scrub: number | null; onScrub: (value: number) => void }) {
  const { intro } = useLive(live);
  return <Range label="Сборка вручную, %" value={Math.round((scrub ?? intro.build) * 100)} min={0} max={100} step={1} onChange={(value) => onScrub(value / 100)} />;
}

// ---------- the page ----------

export function CadPreview({ models }: { models: ModelEntry[] }) {
  // The settings of the last visit in this browser.
  const [saved] = useState(readSaved);
  const [modelName, setModelName] = useState(() => (saved?.model && models.some((entry) => entry.name === saved.model) ? saved.model : models[0]?.name ?? ""));
  const [motion, setMotion] = useState<MotionParams>(() => saved?.motion ?? MOTION_CASE);
  const [look, setLook] = useState<CadSceneLook>(() => saved?.look ?? DEFAULT_LOOK);
  const [model, setModel] = useState<CadModel | null>(null);
  const [places, setPlaces] = useState<Array<{ id: string; label: string }>>([]);
  const [controls, setControls] = useState<CadSceneControls | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [live] = useState(createLive);
  const [scrub, setScrub] = useState<number | null>(null);
  const [json, setJson] = useState("");
  const [jsonProblem, setJsonProblem] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ model: modelName, motion, look } satisfies Saved));
    } catch {
      // Storage full or blocked: the settings live in this tab only.
    }
  }, [modelName, motion, look]);

  const entry = models.find((item) => item.name === modelName);
  // The curtain shows the model's name unless another title is set.
  const sceneMotion = useMemo(() => {
    // Kept to the ranges while a number is being typed (0 on the way to 90 s must not spin the camera).
    const safe = readMotion(motion);
    return { ...safe, intro: { ...safe.intro, title: safe.intro.title || entry?.title || "" } };
  }, [motion, entry]);
  type MotionGroup = Exclude<keyof MotionParams, "reducedMotion">;
  const set = useCallback(<K extends MotionGroup>(group: K, patch: Partial<MotionParams[K]>) => {
    setMotion((current) => ({ ...current, [group]: { ...current[group], ...patch } }));
  }, []);
  const setLayer = (name: string, patch: Partial<LayerLook>) =>
    setLook((current) => {
      const kind = model?.layers.find((layer) => layer.name === name)?.kind ?? "other";
      const base = current.layers[name] ?? { ...DEFAULT_LOOKS[kind], visible: true };
      return { ...current, layers: { ...current.layers, [name]: { ...base, ...patch } } };
    });

  const onModel = useCallback((next: CadModel, nextPlaces: Array<{ id: string; label: string }>) => {
    setModel(next);
    setPlaces(nextPlaces);
    setFocus(null);
    setScrub(null);
  }, []);
  const settingsJson = JSON.stringify({ motion, look }, null, 2);
  const size = model ? model.bounds.max.map((value, axis) => (value - model.bounds.min[axis]).toFixed(1)).join(" × ") : "";
  const layerLook = (name: string, kind: keyof typeof DEFAULT_LOOKS): LayerLook => look.layers[name] ?? { ...DEFAULT_LOOKS[kind], visible: true };

  return (
    <div className="cadp">
      <header className="cadp-top">
        <Link href="/studio" className="cadp-back">← Studio</Link>
        <strong>3D-сцена · предпросмотр анимации</strong>
        <span className="cadp-status" aria-live="polite">
          {model ? `${model.meta.title} · ${model.parts.length} деталей · ${model.meta.triangles.toLocaleString("ru-RU")} треугольников` : "Загрузка модели…"}
          <LiveStatus live={live} ready={model !== null} />
        </span>
      </header>

      <main className="cadp-body">
        <section className="cadp-stage" aria-label="Сцена">
          <CadSceneView
              key={modelName}
              className="cadp-scene"
              modelUrl={`/api/admin/cad-model/${modelName}`}
              motion={sceneMotion}
              look={look}
              label={`3D-модель: ${entry?.title ?? modelName}`}
              onModel={onModel}
              onControls={setControls}
              onFocus={setFocus}
              onHover={(hit) => live.set({ hovered: hit?.label ?? "" })}
              onIntro={(intro) => live.set({ intro })}
            />
          {places.length ? (
            <div className="cadp-tour" role="group" aria-label="Показать на модели">
              <button type="button" aria-pressed={focus === null} onClick={() => controls?.flyTo(null)}>Весь объект</button>
              {places.map((place) => (
                <button
                  key={place.id}
                  type="button"
                  aria-pressed={focus === place.id}
                  onClick={() => controls?.flyTo(place.id)}
                  onPointerEnter={() => controls?.highlight(place.id)}
                  onPointerLeave={() => controls?.highlight(null)}
                  onFocus={() => controls?.highlight(place.id)}
                  onBlur={() => controls?.highlight(null)}
                >
                  {place.label}
                </button>
              ))}
            </div>
          ) : null}
        </section>

        <aside className="cadp-panel" aria-label="Параметры сцены">
          <Group title="Модель" open>
            <Choice label="Чертёж" value={modelName} options={models.map((item) => ({ value: item.name, label: item.title }))} onChange={setModelName} />
            {model ? (
              <dl className="cadp-facts">
                <dt>Источник</dt><dd>{model.meta.source}</dd>
                <dt>Единицы</dt><dd>{model.meta.sourceUnits}</dd>
                <dt>Размер</dt><dd>{size} м</dd>
                <dt>Слои</dt><dd>{model.layers.map((layer) => layer.label).join(", ")}</dd>
              </dl>
            ) : null}
            <div className="cadp-buttons">
              <button type="button" onClick={() => { setScrub(null); controls?.replay(); }} disabled={!controls}>▶ Вступление заново</button>
            </div>
            <BuildScrub live={live} scrub={scrub} onScrub={(value) => { setScrub(value); controls?.scrub(value); }} />
            <div className="cadp-buttons">
              <button type="button" onClick={() => { setScrub(null); controls?.scrub(null); }} disabled={scrub === null}>Собрать до конца</button>
            </div>
          </Group>

          <Group title="Вступление: шторка с названием" open>
            <Check label="Шторка над сценой" checked={motion.intro.enabled} onChange={(enabled) => set("intro", { enabled })} />
            <label className="cadp-select">
              <span>Надпись на шторке</span>
              <input value={motion.intro.title} placeholder={entry?.title ?? ""} onChange={(event) => set("intro", { title: event.target.value })} />
            </label>
            <Range label="Пауза до движения" value={motion.intro.hold} {...span(MOTION_LIMITS.intro.hold)} step={50} unit="мс" onChange={(hold) => set("intro", { hold })} />
            <Range label="Уход шторки вниз" value={motion.intro.slide} {...span(MOTION_LIMITS.intro.slide)} step={50} unit="мс" onChange={(slide) => set("intro", { slide })} />
            <Curve label="Кривая шторки" value={motion.intro.ease} onChange={(ease) => set("intro", { ease })} />
            <Range label="Проявление сцены" value={motion.intro.fade} {...span(MOTION_LIMITS.intro.fade)} step={50} unit="мс" onChange={(fade) => set("intro", { fade })} />
          </Group>

          <Group title="Сборка модели">
            <Check label="Детали собираются по очереди" checked={motion.assembly.enabled} onChange={(enabled) => set("assembly", { enabled })} />
            <Choice label="Порядок внутри этапа" value={motion.assembly.order} options={ORDERS} onChange={(order) => set("assembly", { order })} />
            <Range label="Начало после паузы" value={motion.assembly.delay} {...span(MOTION_LIMITS.assembly.delay)} step={50} unit="мс" onChange={(delay) => set("assembly", { delay })} />
            <Range label="Длительность всей сборки" value={motion.assembly.duration} {...span(MOTION_LIMITS.assembly.duration)} step={100} unit="мс" onChange={(duration) => set("assembly", { duration })} />
            <Range label="Доля этапа на одну деталь" value={Math.round(motion.assembly.window * 100)} min={MOTION_LIMITS.assembly.window[0] * 100} max={MOTION_LIMITS.assembly.window[1] * 100} step={1} unit="%" onChange={(value) => set("assembly", { window: value / 100 })} />
            <Range label="Балки опускаются с высоты, доля радиуса" value={motion.assembly.rise} {...span(MOTION_LIMITS.assembly.rise)} step={0.005} onChange={(rise) => set("assembly", { rise })} />
            <Curve label="Кривая детали" value={motion.assembly.ease} onChange={(ease) => set("assembly", { ease })} />
          </Group>

          <Group title="Камера и перелёты">
            <Range label="Угол обзора" value={motion.camera.fov} {...span(MOTION_LIMITS.camera.fov)} step={1} unit="°" onChange={(fov) => set("camera", { fov })} />
            <Range label="Высота камеры: весь объект" value={motion.camera.elevation} {...span(MOTION_LIMITS.camera.elevation)} step={1} unit="°" onChange={(elevation) => set("camera", { elevation })} />
            <Range label="Высота камеры: место" value={motion.camera.stopElevation} {...span(MOTION_LIMITS.camera.stopElevation)} step={1} unit="°" onChange={(stopElevation) => set("camera", { stopElevation })} />
            <Range label="Доля кадра под модель" value={motion.camera.fill} {...span(MOTION_LIMITS.camera.fill)} step={0.01} onChange={(fill) => set("camera", { fill })} />
            <Range label="Запас вокруг места" value={motion.camera.closeFit} {...span(MOTION_LIMITS.camera.closeFit)} step={0.05} onChange={(closeFit) => set("camera", { closeFit })} />
            <Range label="Перелёт" value={motion.flight.duration} {...span(MOTION_LIMITS.flight.duration)} step={50} unit="мс" onChange={(duration) => set("flight", { duration })} />
            <Range label="Подскок между местами" value={motion.flight.hop} {...span(MOTION_LIMITS.flight.hop)} step={0.05} onChange={(hop) => set("flight", { hop })} />
          </Group>

          <Group title="Вращение и управление">
            <Check label="Камера кружит сама" checked={motion.turn.auto} onChange={(auto) => set("turn", { auto })} />
            <Range label="Полный круг: весь объект" value={motion.turn.overview} {...span(MOTION_LIMITS.turn.overview)} step={5} unit="с" onChange={(overview) => set("turn", { overview })} />
            <Range label="Полный круг: место" value={motion.turn.close} {...span(MOTION_LIMITS.turn.close)} step={5} unit="с" onChange={(close) => set("turn", { close })} />
            <Range label="Пауза после поворота рукой" value={motion.turn.resumeAfterDrag} {...span(MOTION_LIMITS.turn.resumeAfterDrag)} step={100} unit="мс" onChange={(resumeAfterDrag) => set("turn", { resumeAfterDrag })} />
            <Range label="Поворот за ширину сцены" value={motion.turn.dragDegrees} {...span(MOTION_LIMITS.turn.dragDegrees)} step={5} unit="°" onChange={(dragDegrees) => set("turn", { dragDegrees })} />
            <Check label="Колесо приближает" checked={motion.turn.wheelZoom} onChange={(wheelZoom) => set("turn", { wheelZoom })} />
            <Check label="Наклон камеры вертикальным перетаскиванием" checked={motion.turn.tilt} onChange={(tilt) => set("turn", { tilt })} />
            <Range label="Кадров в секунду, не больше" value={motion.frame.fps} {...span(MOTION_LIMITS.frame.fps)} step={5} onChange={(fps) => set("frame", { fps })} />
          </Group>

          <Group title="Метки и подсветка">
            <Check label="Метки над местами" checked={motion.pins.show} onChange={(show) => set("pins", { show })} />
            <Range label="Размер шарика, доля радиуса" value={motion.pins.size} {...span(MOTION_LIMITS.pins.size)} step={0.001} onChange={(size) => set("pins", { size })} />
            <Range label="Высота над местом, доля радиуса" value={motion.pins.lift} {...span(MOTION_LIMITS.pins.lift)} step={0.005} onChange={(lift) => set("pins", { lift })} />
            <Range label="Метки гаснут ближе, чем" value={motion.pins.fadeFrom} {...span(MOTION_LIMITS.pins.fadeFrom)} step={0.01} onChange={(fadeFrom) => set("pins", { fadeFrom })} />
            <Range label="…и видны полностью дальше, чем" value={motion.pins.fadeTo} {...span(MOTION_LIMITS.pins.fadeTo)} step={0.01} onChange={(fadeTo) => set("pins", { fadeTo })} />
            <Range label="Радиус попадания в метку" value={motion.pins.pickRadius} {...span(MOTION_LIMITS.pins.pickRadius)} step={1} unit="px" onChange={(pickRadius) => set("pins", { pickRadius })} />
            <Check label="Подсветка детали под курсором, клик — перелёт к ней" checked={motion.pins.hoverParts} onChange={(hoverParts) => set("pins", { hoverParts })} />
          </Group>

          <Group title="Вид">
            <Choice
              label="Тема"
              value={look.theme}
              options={[{ value: "site", label: "Как на сайте" }, { value: "light", label: "Светлая" }, { value: "dark", label: "Тёмная" }]}
              onChange={(theme) => setLook((current) => ({ ...current, theme }))}
            />
            <Check label="Тени" checked={look.shadows} onChange={(shadows) => setLook((current) => ({ ...current, shadows }))} />
            <Range label="Горизонтали рельефа, шаг (0 — нет)" value={look.contours} {...span(LOOK_LIMITS.contours)} step={0.1} unit="м" onChange={(contours) => setLook((current) => ({ ...current, contours }))} />
            <Range label="Разнести слои по высоте" value={look.explode} {...span(LOOK_LIMITS.explode)} step={0.01} onChange={(explode) => setLook((current) => ({ ...current, explode }))} />
            {model?.layers.map((layer) => {
              const own = layerLook(layer.name, layer.kind);
              return (
                <fieldset key={layer.name} className="cadp-layer">
                  <legend>{layer.label} <small>{layer.name}</small></legend>
                  <Check label="Показывать" checked={own.visible} onChange={(visible) => setLayer(layer.name, { visible })} />
                  <label>Светлая тема <input type="color" value={own.light} onChange={(event) => setLayer(layer.name, { light: event.target.value })} /></label>
                  <label>Тёмная тема <input type="color" value={own.dark} onChange={(event) => setLayer(layer.name, { dark: event.target.value })} /></label>
                </fieldset>
              );
            })}
          </Group>

          <Group title="Доступность">
            <Choice<ReducedMotion>
              label="Уменьшение движения"
              value={motion.reducedMotion}
              options={[{ value: "system", label: "Как в системе посетителя" }, { value: "reduce", label: "Всегда без движения" }, { value: "no-preference", label: "Всегда с движением" }]}
              onChange={(reducedMotion) => setMotion((current) => ({ ...current, reducedMotion }))}
            />
          </Group>

          <Group title="Настройки целиком (JSON)">
            <textarea
              className="cadp-json"
              value={json || settingsJson}
              onChange={(event) => { setJson(event.target.value); setJsonProblem(""); }}
              spellCheck={false}
              aria-label="Настройки в JSON"
            />
            {jsonProblem ? <small className="cadp-problem" role="alert">{jsonProblem}</small> : null}
            <small className="cadp-note">Поля, которых нет в тексте, не меняются; числа приводятся к пределам ползунков.</small>
            <div className="cadp-buttons">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(settingsJson).then(() => {
                    setCopied(true);
                    window.setTimeout(() => setCopied(false), 1500);
                  });
                }}
              >
                {copied ? "Скопировано" : "Скопировать"}
              </button>
              <button
                type="button"
                disabled={!json}
                onClick={() => {
                  let parsed: unknown;
                  try {
                    parsed = JSON.parse(json);
                  } catch {
                    setJsonProblem("Это не JSON: проверьте скобки и кавычки");
                    return;
                  }
                  const next = readSettings(parsed, { motion, look });
                  if (!next) {
                    setJsonProblem("Нет полей motion и look: возьмите текст кнопкой «Скопировать»");
                    return;
                  }
                  setMotion(next.motion);
                  setLook(next.look);
                  setJson("");
                }}
              >
                Применить из текста
              </button>
              <button type="button" onClick={() => { setMotion(MOTION_CASE); setLook(DEFAULT_LOOK); setJson(""); setJsonProblem(""); }}>Сбросить к исходным</button>
              <button type="button" onClick={() => { setMotion(MOTION_404); setJson(""); setJsonProblem(""); }}>Тайминги страницы 404</button>
            </div>
          </Group>
        </aside>
      </main>
    </div>
  );
}
