"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Loader2,
  Minus,
  Plus,
} from "lucide-react";
import { CalculatorSuccess } from "@/components/calculator-success";
import { calculateEstimate } from "@/lib/calculator";
import { leadDelivery, type LeadDelivery } from "@/lib/lead-delivery";
import {
  defaultCalculatorStudioConfig,
  normalizeCalculatorConfig,
  type CalculatorStudioConfig,
} from "@/studio/config/calculator";
import {
  STUDIO_MODE_KEY,
  readCalculatorConfig,
} from "@/studio/runtime/storage";

type CalculatorProps = {
  initialType?: string;
  /** Published calculator settings from the server (CAL-1); the built-in defaults when absent. */
  config?: CalculatorStudioConfig;
};

export function Calculator({ initialType, config = defaultCalculatorStudioConfig }: CalculatorProps) {
  // Studio's live preview may replace this with unsaved settings (see the effect below).
  const [calculatorConfig, setCalculatorConfig] = useState<CalculatorStudioConfig>(config);
  const [step, setStep] = useState(1);
  // A service page links here with `?type=<service name>`; an unknown name falls back
  // to the first type through the derived `type` below.
  const [chosenType, setType] = useState(initialType ?? config.types[0]?.name ?? "");
  const [delivery, setDelivery] = useState<LeadDelivery>("unconfirmed");
  const [rawArea, setArea] = useState(config.areaPresets[0]?.value ?? config.pricing.minArea);
  // Text the user is typing in the area field; committed (and clamped) on blur/Enter,
  // so intermediate values like "5" on the way to "5000" are not forced to minArea.
  const [areaDraft, setAreaDraft] = useState<string | null>(null);
  const [selectedComplexity, setComplexity] = useState<string[]>([]);
  const [selectedOutput, setOutput] = useState(config.outputs[0] ?? "");
  const [selectedUrgency, setUrgency] = useState(config.urgencies[0] ?? "");
  // One key per submission attempt: a retry after a network error reuses it and the
  // server returns the already created lead instead of a duplicate.
  const [idempotencyKey, setIdempotencyKey] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [sent, setSent] = useState(false);
  const [leadId, setLeadId] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (window.sessionStorage.getItem(STUDIO_MODE_KEY) !== "1") return;

    const stored = readCalculatorConfig();
    if (stored) setCalculatorConfig(normalizeCalculatorConfig(stored));
  }, []);

  // Selections are derived against the active config instead of being synced in an effect.
  const { minArea, maxArea } = calculatorConfig.pricing;
  const clampArea = (value: number) => Math.max(minArea, Math.min(maxArea, value));
  const type = calculatorConfig.types.some((item) => item.name === chosenType)
    ? chosenType
    : calculatorConfig.types[0]?.name ?? chosenType;
  const output = calculatorConfig.outputs.includes(selectedOutput) ? selectedOutput : calculatorConfig.outputs[0] ?? selectedOutput;
  const urgency = calculatorConfig.urgencies.includes(selectedUrgency) ? selectedUrgency : calculatorConfig.urgencies[0] ?? selectedUrgency;
  const area = clampArea(Number.isFinite(rawArea) ? rawArea : minArea);
  const complexity = useMemo(
    () => selectedComplexity.filter((item) => calculatorConfig.conditions.includes(item)),
    [selectedComplexity, calculatorConfig.conditions],
  );

  function commitAreaDraft() {
    if (areaDraft === null) return;
    const parsed = Number(areaDraft.replace(/\s/g, "").replace(",", "."));
    setArea(Number.isFinite(parsed) && parsed > 0 ? clampArea(parsed) : area);
    setAreaDraft(null);
  }

  const estimate = useMemo(
    () => calculateEstimate({ type, area, complexity, output, urgency }, calculatorConfig),
    [type, area, complexity, output, urgency, calculatorConfig],
  );

  const selectedType =
    calculatorConfig.types.find((item) => item.name === type) ?? calculatorConfig.types[0];

  const toggleCondition = (value: string) =>
    setComplexity((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    );

  const changeArea = (delta: number) => {
    setAreaDraft(null);
    setArea(clampArea(area + delta));
  };

  const next = () => {
    setError("");
    commitAreaDraft();
    if (step === 2 && (!Number.isFinite(area) || area < minArea)) {
      setError("Укажите допустимую площадь объекта.");
      return;
    }
    setStep((current) => Math.min(4, current + 1));
  };

  const back = () => {
    setError("");
    setStep((current) => Math.max(1, current - 1));
  };

  function reset() {
    setStep(1);
    setType(calculatorConfig.types[0]?.name ?? defaultCalculatorStudioConfig.types[0].name);
    setArea(calculatorConfig.areaPresets[0]?.value ?? minArea);
    setAreaDraft(null);
    setIdempotencyKey(null);
    setComplexity([]);
    setOutput(calculatorConfig.outputs[0] ?? defaultCalculatorStudioConfig.outputs[0]);
    setUrgency(calculatorConfig.urgencies[0] ?? defaultCalculatorStudioConfig.urgencies[0]);
    setPhone("");
    setSent(false);
    setLeadId("");
    setError("");
  }

  async function submit() {
    const normalizedPhone = phone.replace(/[^+\d]/g, "");

    if (normalizedPhone.length < 10) {
      setError("Укажите номер телефона, чтобы мы могли связаться.");
      return;
    }

    setLoading(true);
    setError("");
    const key = idempotencyKey ?? (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `lead-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    if (!idempotencyKey) setIdempotencyKey(key);

    try {
      const response = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": key },
        body: JSON.stringify({
          phone: normalizedPhone,
          type,
          area,
          complexity,
          output,
          urgency,
          estimate,
        }),
      });

      const data = (await response.json()) as {
        ok?: boolean;
        leadId?: string;
        message?: string;
        persisted?: unknown;
        telegram?: unknown;
      };

      if (!response.ok || !data.ok) {
        throw new Error(data.message || "Не удалось отправить заявку");
      }

      setLeadId(data.leadId ?? "");
      setDelivery(leadDelivery(data));
      setSent(true);
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Не удалось отправить заявку. Попробуйте ещё раз.",
      );
    } finally {
      setLoading(false);
    }
  }

  if (sent) {
    return (
      <CalculatorSuccess
        delivery={delivery}
        estimate={estimate}
        type={type}
        area={area}
        output={output}
        urgency={urgency}
        leadId={leadId}
        onReset={reset}
      />
    );
  }

  return (
    <div className="calculator-shell">
      <div className="calculator-main">
        <div className="progress">
          <div className="progress-head">
            <span>Шаг {step} из 4</span>
            <span>
              {step === 1 ? "Метод" : step === 2 ? "Размер" : step === 3 ? "Условия" : "Контакт"}
            </span>
          </div>
          <div aria-hidden="true">
            <i style={{ width: (step * 25) + "%" }} />
          </div>
        </div>

        {step === 1 && (
          <div className="calc-step">
            <p className="eyebrow">01 / Работа</p>
            <h2>Какой результат нужен?</h2>
            <p className="calc-intro">
              Выберите ближайший вариант. После заявки специалист сможет скорректировать состав работ.
            </p>

            <div className="choice-grid calculator-services">
              {calculatorConfig.types.map((item) => {
                const active = type === item.name;
                return (
                  <button
                    type="button"
                    className={active ? "choice choice-service active" : "choice choice-service"}
                    onClick={() => setType(item.name)}
                    key={item.name}
                    aria-pressed={active}
                  >
                    <span className="choice-service-top">
                      <b>{item.tag}</b>
                      {active && <Check size={16} />}
                    </span>
                    <strong>{item.name}</strong>
                    <small>{item.hint}</small>
                  </button>
                );
              })}
            </div>

            <div className="selected-method">
              <span>Выбрано</span>
              <strong>{selectedType?.name}</strong>
              <small>{selectedType?.hint}</small>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="calc-step">
            <p className="eyebrow">02 / Размер</p>
            <h2>Какой масштаб объекта?</h2>
            <p className="calc-intro">
              Площадь может быть приблизительной. Для линейных объектов оставьте ближайший эквивалент и уточните задачу в заявке.
            </p>

            <div className="area-control">
              <button type="button" onClick={() => changeArea(-calculatorConfig.pricing.areaStep)} aria-label="Уменьшить площадь">
                <Minus size={18} />
              </button>
              <label>
                <span>Площадь, м²</span>
                <input
                  type="number"
                  min={calculatorConfig.pricing.minArea}
                  max={calculatorConfig.pricing.maxArea}
                  step={calculatorConfig.pricing.areaStep}
                  inputMode="numeric"
                  value={areaDraft ?? String(area)}
                  onChange={(event) => setAreaDraft(event.target.value)}
                  onBlur={commitAreaDraft}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") commitAreaDraft();
                  }}
                  aria-describedby="area-range-hint"
                />
              </label>
              <button type="button" onClick={() => changeArea(calculatorConfig.pricing.areaStep)} aria-label="Увеличить площадь">
                <Plus size={18} />
              </button>
            </div>

            <div className="area-presets">
              {calculatorConfig.areaPresets.map((preset) => (
                <button
                  type="button"
                  className={area === preset.value ? "area-preset active" : "area-preset"}
                  onClick={() => { setAreaDraft(null); setArea(preset.value); }}
                  key={preset.label}
                >
                  {preset.label}
                </button>
              ))}
            </div>
            <label className="area-range">
              <span>Быстрый выбор масштаба</span>
              <input
                type="range"
                min={calculatorConfig.pricing.minArea}
                max={calculatorConfig.pricing.maxArea}
                step={calculatorConfig.pricing.areaStep}
                value={area}
                onChange={(event) => { setAreaDraft(null); setArea(Number(event.target.value)); }}
                aria-label="Площадь объекта"
              />
              <div id="area-range-hint"><small>{calculatorConfig.pricing.minArea.toLocaleString("ru-RU")} м²</small><small>{calculatorConfig.pricing.maxArea.toLocaleString("ru-RU")} м²</small></div>
            </label>
          </div>
        )}

        {step === 3 && (
          <div className="calc-step">
            <p className="eyebrow">03 / Условия</p>
            <h2>Что может повлиять на работу?</h2>
            <p className="calc-intro">
              Отметьте всё, что известно. Если ничего особенного нет, оставьте пусто.
            </p>

            <div className="choice-grid conditions-grid">
              {calculatorConfig.conditions.map((item) => {
                const active = complexity.includes(item);
                return (
                  <button
                    type="button"
                    className={active ? "choice active" : "choice"}
                    onClick={() => toggleCondition(item)}
                    key={item}
                    aria-pressed={active}
                  >
                    {active ? <Check size={16} /> : <span className="choice-marker" />}
                    {item}
                  </button>
                );
              })}
            </div>

            <div className="calc-subsection">
              <span className="calc-label">Срок выполнения</span>
              <div className="choice-grid compact">
                {calculatorConfig.urgencies.map((item) => (
                  <button
                    type="button"
                    className={urgency === item ? "choice active" : "choice"}
                    onClick={() => setUrgency(item)}
                    key={item}
                    aria-pressed={urgency === item}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>

            <div className="calc-subsection">
              <label className="field">
                <span>Формат результата</span>
                <select value={output} onChange={(event) => setOutput(event.target.value)}>
                  {calculatorConfig.outputs.map((item) => <option key={item}>{item}</option>)}
                </select>
              </label>
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="calc-step">
            <p className="eyebrow">04 / Контакт</p>
            <h2>Куда отправить расчёт?</h2>
            <p className="calc-intro">
              Оставьте телефон. Предварительная оценка появится сразу, а финальный расчёт уточним после контакта.
            </p>

            <label className="field">
              <span>Телефон</span>
              <input
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="+7 7XX XXX XX XX"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !loading) void submit();
                }}
              />
            </label>

            <div className="estimate-preview">
              <div>
                <span>Ориентировочная стоимость</span>
                <strong>{estimate.price.toLocaleString("ru-RU")} ₸</strong>
              </div>
              <div>
                <span>Ориентировочный срок</span>
                <strong>{estimate.days} раб. дн.</strong>
              </div>
              <small>
                Оценка зависит от условий объекта и не заменяет финальное коммерческое предложение.
              </small>
            </div>

            {error && <div className="calc-error" role="alert">{error}</div>}

            <button type="button" className="button button-dark full" onClick={submit} disabled={loading}>
              {loading ? (
                <><Loader2 size={18} className="spin" /> Отправляем</>
              ) : (
                <>Отправить заявку <ArrowRight size={18} /></>
              )}
            </button>
          </div>
        )}

        {step < 4 && error && <div className="calc-error" role="alert">{error}</div>}

        <div className="calc-nav">
          <button type="button" className="button button-muted" disabled={step === 1 || loading} onClick={back}>
            <ArrowLeft size={17} /> Назад
          </button>
          {step < 4 && (
            <button type="button" className="button button-dark" onClick={next}>
              Далее <ArrowRight size={17} />
            </button>
          )}
        </div>
      </div>

      <aside className="calculator-summary">
        <div className="summary-kicker">
          <p className="eyebrow">LIVE / ОЦЕНКА</p>
          <span className="live-dot" />
        </div>
        <strong>{estimate.price.toLocaleString("ru-RU")} ₸</strong>
        <span>{estimate.days} рабочих дней · ориентир</span>

        <div className="summary-progress">
          {[1, 2, 3, 4].map((item) => (
            <span className={item <= step ? "done" : ""} key={item}>
              {item <= step ? <Check size={11} /> : item}
            </span>
          ))}
        </div>

        <div className="summary-lines">
          <span><b>Работа</b>{type}</span>
          <span><b>Площадь</b>{area.toLocaleString("ru-RU")} м²</span>
          <span><b>Условия</b>{complexity.length ? complexity.length + " выбрано" : "Без осложнений"}</span>
          <span><b>Формат</b>{output}</span>
          <span><b>Срок</b>{urgency}</span>
        </div>

        {!!estimate.breakdown.length && (
          <details className="summary-breakdown">
            <summary>Как считается</summary>
            <div>
              {estimate.breakdown.map((item) => (
                <span key={item.key}>
                  <b>{item.label}</b>
                  {item.kind === "input" || item.key === "rawPrice" ? item.value.toLocaleString("ru-RU") + " ₸" : item.value.toFixed(2) + "×"}
                </span>
              ))}
            </div>
          </details>
        )}

        <p className="summary-note">
          Цена считается автоматически по базовым параметрам и нужна для первичной оценки. Точный расчёт — после уточнения объекта.
        </p>
      </aside>
    </div>
  );
}
