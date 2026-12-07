import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The route is guarded by the Studio session; here we test what happens behind the guard.
vi.mock("@/lib/admin-auth", () => ({ requireAdminApi: async () => ({ ok: true }) }));
import { GET, POST, PUT } from "@/app/api/admin/calculator/route";
import { calculateEstimate } from "@/lib/calculator";
import {
  calculatorSettingsMode,
  CalculatorSettingsError,
  createLocalCalculatorStore,
  getPublishedCalculatorConfig,
} from "@/lib/calculator-settings";
import { defaultCalculatorStudioConfig, type CalculatorStudioConfig } from "@/studio/config/calculator";

const clone = (): CalculatorStudioConfig => JSON.parse(JSON.stringify(defaultCalculatorStudioConfig)) as CalculatorStudioConfig;
const input = { type: "Топографическая съёмка", area: 1000, complexity: [], output: "DWG", urgency: "Обычный срок" };

describe("calculator settings — local dev store (CAL-1)", () => {
  let dir = "";
  let file = "";
  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "calc-settings-"));
    file = path.join(dir, "nested", "calculator.json");
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("starts from the built-in prices with version 0", async () => {
    const settings = await createLocalCalculatorStore(file).read();
    expect(settings).toMatchObject({ mode: "local", version: 0, status: "default", published: null });
    expect(settings.draft).toEqual(defaultCalculatorStudioConfig);
  });

  it("saves a draft, publishes exactly it and the published prices change the estimate", async () => {
    const store = createLocalCalculatorStore(file);
    const config = clone();
    config.pricing.base["Топографическая съёмка"] = 999_000;

    const draft = await store.saveDraft(config, 0);
    expect(draft).toMatchObject({ version: 1, status: "draft", published: null });

    const published = await store.publish(1);
    expect(published).toMatchObject({ version: 2, status: "published" });
    expect(published.published?.pricing.base["Топографическая съёмка"]).toBe(999_000);

    const before = calculateEstimate(input, defaultCalculatorStudioConfig).price;
    const after = calculateEstimate(input, published.published ?? defaultCalculatorStudioConfig).price;
    expect(after).toBeGreaterThan(before);

    // A later draft does not touch what visitors see until it is published.
    const next = clone();
    next.pricing.base["Топографическая съёмка"] = 1;
    const changed = await store.saveDraft(next, 2);
    expect(changed.status).toBe("changes");
    expect(changed.published?.pricing.base["Топографическая съёмка"]).toBe(999_000);
  });

  it("refuses a stale version instead of overwriting another editor's save", async () => {
    const store = createLocalCalculatorStore(file);
    await store.saveDraft(clone(), 0);
    await expect(store.saveDraft(clone(), 0)).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(store.publish(0)).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("refuses to publish broken formulas", async () => {
    const store = createLocalCalculatorStore(file);
    const config = clone();
    config.formulas.definitions = config.formulas.definitions.map((item) => ({ ...item, expression: "area * (" }));
    await store.saveDraft(config, 0);
    const error = await store.publish(1).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(CalculatorSettingsError);
    expect((error as CalculatorSettingsError).code).toBe("INVALID_FORMULAS");
  });

  it("rejects a non-object config and writes the file atomically", async () => {
    const store = createLocalCalculatorStore(file);
    await expect(store.saveDraft("prices", 0)).rejects.toMatchObject({ code: "INVALID_CONFIG" });
    await store.saveDraft(clone(), 0);
    expect(JSON.parse(await readFile(file, "utf8")).version).toBe(1);
    expect(await readdir(path.dirname(file))).toEqual(["calculator.json"]);
  });
});

describe("calculator settings — without a database outside `next dev`", () => {
  it("is read-only and prices leads with the built-in defaults", async () => {
    expect(calculatorSettingsMode()).toBe("readonly");
    expect(await getPublishedCalculatorConfig()).toEqual(defaultCalculatorStudioConfig);
  });

  it("the admin API reports the mode and refuses writes with a clear message", async () => {
    const read = await (await GET()).json();
    expect(read).toMatchObject({ ok: true, settings: { mode: "readonly", version: 0 } });

    const save = await PUT(new Request("http://localhost/api/admin/calculator", { method: "PUT", body: JSON.stringify({ config: clone(), expectedVersion: 0 }) }));
    expect(save.status).toBe(503);
    expect((await save.json()).code).toBe("READONLY");

    const badPublish = await POST(new Request("http://localhost/api/admin/calculator", { method: "POST", body: JSON.stringify({ action: "publish" }) }));
    expect(badPublish.status).toBe(400);
  });
});
