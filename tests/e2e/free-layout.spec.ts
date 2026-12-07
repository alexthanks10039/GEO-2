import { expect, test, type FrameLocator, type Page } from "@playwright/test";
import { signIn } from "./helpers";

/**
 * «Свободная секция» (debug list 6, stages 1–4): free drag with guides and grid, automatic phone flow, phone
 * manual layout and «Вернуть авто», keyboard, lock, layers, duplicate, new elements with the contrast hint, several
 * elements moved and aligned together. Desktop only (the page builder).
 */

const SELECTED = '[class*="_DraggableComponent--isSelected_"]';

async function openWithSection(page: Page) {
  await signIn(page);
  await page.goto("/studio?engine=puck");
  await expect(page.getByText("Только в браузере")).toBeVisible({ timeout: 20_000 });
  const canvas = page.frameLocator(".puck-studio-editor iframe");
  await expect(canvas.locator('[data-puck-component="hero-home"]')).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Добавить блок" }).click();
  await page.locator('[data-testid="drawer-item:FreeSectionBlock"] .puck-drawer-open').click();
  for (const type of ["ButtonElement", "ShapeElement", "ShapeElement", "ShapeElement"]) {
    await page.locator(`[data-testid="drawer-item:${type}"] .puck-drawer-open`).click();
  }
  const elements = canvas.locator(".pk-free [data-pk-el][data-puck-component]");
  await expect(elements).toHaveCount(4);
  await elements.first().scrollIntoViewIfNeeded();
  return { canvas, elements };
}

async function boxIn(canvas: FrameLocator, index: number) {
  return canvas.locator(".pk-free").evaluate((section, i) => {
    const s = section.getBoundingClientRect();
    const r = section.querySelectorAll("[data-pk-el][data-puck-component]")[i].getBoundingClientRect();
    return { x: Math.round(r.left - s.left), y: Math.round(r.top - s.top), w: Math.round(r.width), h: Math.round(r.height), sectionWidth: Math.round(s.width) };
  }, index);
}

async function clickCentre(page: Page, locator: ReturnType<FrameLocator["locator"]>) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box) throw new Error("no box to click");
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

async function mouseDrag(page: Page, from: { x: number; y: number }, by: { x: number; y: number }, during?: () => Promise<void>) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + by.x / 2, from.y + by.y / 2, { steps: 8 });
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps: 8 });
  if (during) await during();
  await page.mouse.up();
}

test.describe("free layout section", () => {
  test.describe.configure({ timeout: 120_000 });
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, "the page builder is a desktop tool");
  });

  test("drag moves an element with grid/guides and the position stays after reload", async ({ page }) => {
    const { canvas, elements } = await openWithSection(page);
    const before = await boxIn(canvas, 1);
    const handle = await elements.nth(1).boundingBox();
    if (!handle) throw new Error("no element box");
    let guides = 0;
    await mouseDrag(page, { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }, { x: 160, y: 0 }, async () => {
      guides = await canvas.locator(".pk-guide").count();
    });
    expect(guides).toBeGreaterThan(0); // the shapes share one row: the y guide shows
    const after = await boxIn(canvas, 1);
    expect(after.x).toBeGreaterThan(before.x + 40);
    expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(2); // snapped to the same row
    await page.reload();
    await expect(canvas.locator(".pk-free [data-pk-el]")).toHaveCount(4, { timeout: 20_000 });
    expect((await boxIn(canvas, 1)).x).toBe(after.x);
  });

  test("phone: automatic flow without overlaps; moving freezes it, «Вернуть авто» restores", async ({ page }) => {
    const { canvas, elements } = await openWithSection(page);
    await page.getByRole("button", { name: "Показать как Телефон" }).click();
    const section = canvas.locator(".pk-free");
    await expect(section).toHaveAttribute("data-mobile", "auto");
    const rects = await section.evaluate((node) => {
      const s = node.getBoundingClientRect();
      return Array.from(node.querySelectorAll("[data-pk-el]")).map((element) => {
        const r = element.getBoundingClientRect();
        return { l: r.left - s.left, t: r.top - s.top, r: r.right - s.left, b: r.bottom - s.top, sw: s.width, sh: s.height };
      });
    });
    for (const [i, a] of rects.entries()) {
      expect(a.l).toBeGreaterThanOrEqual(0);
      expect(a.r).toBeLessThanOrEqual(a.sw + 1);
      expect(a.b).toBeLessThanOrEqual(a.sh + 1);
      for (const b of rects.slice(i + 1)) expect(a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1).toBe(false);
    }
    await elements.nth(2).scrollIntoViewIfNeeded();
    const shape = await elements.nth(2).boundingBox();
    if (!shape) throw new Error("no shape box");
    await mouseDrag(page, { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 }, { x: 0, y: 60 });
    await expect(section).toHaveAttribute("data-mobile", "manual");
    // «Вернуть авто» in the section settings.
    await section.click({ position: { x: 4, y: 4 } });
    await page.getByRole("button", { name: "Вернуть авто" }).click();
    await expect(section).toHaveAttribute("data-mobile", "auto");
  });

  test("keyboard, lock, layers, duplicate and delete", async ({ page }) => {
    const { canvas, elements } = await openWithSection(page);
    await clickCentre(page, elements.nth(1));
    await expect(canvas.locator(SELECTED)).toHaveCount(1);
    const start = await boxIn(canvas, 1);
    await page.keyboard.press("ArrowRight");
    await expect.poll(async () => (await boxIn(canvas, 1)).x).toBeGreaterThan(start.x + 20); // one grid column ≈ 1/48

    // Lock: a drag does not move it.
    await page.getByRole("radio", { name: "Да" }).last().check({ force: true });
    await expect(canvas.locator(".pk-free [data-pk-locked]")).toHaveCount(1);
    const locked = await boxIn(canvas, 1);
    const box = await elements.nth(1).boundingBox();
    if (!box) throw new Error("no box");
    await mouseDrag(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, { x: 120, y: 40 });
    expect(await boxIn(canvas, 1)).toEqual(locked);

    // Layers: «Слой выше» moves the selected element later in the section (painted on top).
    const idOf = (i: number) => canvas.locator(".pk-free [data-pk-el][data-puck-component]").nth(i).getAttribute("data-puck-component");
    await clickCentre(page, elements.nth(2));
    const lifted = await idOf(2);
    await canvas.locator(SELECTED).getByRole("button", { name: "Слой выше" }).click();
    await expect.poll(() => idOf(3)).toBe(lifted);

    // Duplicate: the copy does not lie exactly on the original.
    await canvas.locator(SELECTED).getByRole("button", { name: "Дублировать" }).click();
    await expect(elements).toHaveCount(5);
    const all = await canvas.locator(".pk-free").evaluate((node) => Array.from(node.querySelectorAll("[data-pk-el]")).map((e) => { const r = e.getBoundingClientRect(); return `${Math.round(r.left)}:${Math.round(r.top)}`; }));
    expect(new Set(all).size).toBe(all.length);

    // Delete removes the selected element.
    await page.keyboard.press("Delete");
    await expect(elements).toHaveCount(4);
  });

  test("text and heading elements; Shift + click groups elements that move and align together", async ({ page }) => {
    const { canvas, elements } = await openWithSection(page);
    for (const type of ["TextElement", "HeadingElement"]) await page.locator(`[data-testid="drawer-item:${type}"] .puck-drawer-open`).click();
    await expect(canvas.locator(".pk-free .pk-text")).toHaveCount(2);
    await expect(canvas.locator(".pk-free h2")).toHaveText("Заголовок секции");
    // The heading is selected: its colour fields tell the contrast with the section in each theme.
    await expect(page.getByText(/Контраст с фоном секции: [\d.]+:1 — читается/).filter({ visible: true }).first()).toBeVisible();

    // The corner resizes (it was covered by Puck's «no pointer inside a block» rule).
    const heading = canvas.locator(".pk-free .pk-heading");
    const before = await heading.boundingBox();
    const corner = await heading.locator("[data-pk-resize]").boundingBox();
    if (!before || !corner) throw new Error("no heading box");
    await mouseDrag(page, { x: corner.x + corner.width / 2, y: corner.y + corner.height / 2 }, { x: 90, y: 0 });
    await expect.poll(async () => (await heading.boundingBox())?.width ?? 0).toBeGreaterThan(before.width + 30);

    // Shift + click: two shapes in one group.
    await clickCentre(page, elements.nth(1));
    const second = await elements.nth(2).boundingBox();
    if (!second) throw new Error("no element box");
    await page.keyboard.down("Shift");
    await page.mouse.click(second.x + second.width / 2, second.y + second.height / 2);
    await page.keyboard.up("Shift");
    await expect(canvas.locator(".pk-free [data-pk-group]")).toHaveCount(2);
    await expect(canvas.locator(SELECTED).getByText("Выбрано: 2")).toBeVisible();

    // Moving one member moves both by the same distance.
    const [a, b] = [await boxIn(canvas, 1), await boxIn(canvas, 2)];
    const handle = await elements.nth(1).boundingBox();
    if (!handle) throw new Error("no element box");
    await mouseDrag(page, { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }, { x: 0, y: 96 });
    await expect.poll(async () => (await boxIn(canvas, 1)).y).toBeGreaterThan(a.y + 40);
    const [movedA, movedB] = [await boxIn(canvas, 1), await boxIn(canvas, 2)];
    expect(Math.abs(movedA.y - a.y - (movedB.y - b.y))).toBeLessThanOrEqual(2);
    expect(Math.abs(movedB.x - movedA.x - (b.x - a.x))).toBeLessThanOrEqual(2); // the same offset: they moved together

    // «По левому краю»: both start where the leftmost one does.
    await canvas.locator(SELECTED).getByRole("button", { name: "По левому краю" }).click();
    await expect.poll(async () => (await boxIn(canvas, 2)).x).toBe(Math.min(movedA.x, movedB.x));
    expect((await boxIn(canvas, 1)).x).toBe(Math.min(movedA.x, movedB.x));

    // Escape ends the group.
    await page.keyboard.press("Escape");
    await expect(canvas.locator(".pk-free [data-pk-group]")).toHaveCount(0);
  });
});
