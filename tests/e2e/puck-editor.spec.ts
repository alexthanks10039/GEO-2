import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./helpers";

/**
 * Puck editor, debug list group B (2026-12-02): select vs drag (1, 33), no green chrome (19), readable outline (18),
 * file drop-in (9). Desktop only: the page builder is a desktop tool.
 */

async function openPuck(page: Page) {
  await signIn(page);
  await page.goto("/studio?engine=puck");
  await expect(page.getByText("Только в браузере")).toBeVisible({ timeout: 20_000 });
  const canvas = page.frameLocator("iframe").first();
  await expect(canvas.locator('[data-puck-component="hero-home"]')).toBeVisible({ timeout: 20_000 });
  return canvas;
}

async function blockOrder(page: Page) {
  return page.frameLocator("iframe").first().locator("body").evaluate((body) =>
    Array.from(body.querySelectorAll("[data-puck-component]")).map((element) => element.getAttribute("data-puck-component")),
  );
}

/** True while Puck has a drag in progress on the canvas. */
async function isDragging(page: Page) {
  return page.frameLocator("iframe").first().locator("body").evaluate((body) => Boolean(body.querySelector("[data-dnd-dragging]")));
}

/** Press, hold past Puck's 200 ms delay and move past its 5 px distance; reports whether a drag started. */
async function pressAndMove(page: Page, from: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, from.y + 8, { steps: 4 });
  await page.waitForTimeout(300);
  await page.mouse.move(from.x, from.y + 60, { steps: 10 });
  await page.waitForTimeout(200);
  const started = await isDragging(page);
  await page.keyboard.press("Escape"); // cancel: where Puck drops the block is Puck's own logic, not tested here
  await page.mouse.up();
  await expect.poll(() => isDragging(page)).toBe(false);
  return started;
}

test.describe("puck editor (group B)", () => {
  // Login + Puck boot are slow when the whole suite runs in parallel.
  test.describe.configure({ timeout: 90_000 });
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, "the page builder is a desktop tool");
  });

  test("a press on a block selects it; only the grip handle starts a drag", async ({ page }) => {
    const canvas = await openPuck(page);
    const hero = canvas.locator('[data-puck-component="hero-home"]');
    const box = await hero.boundingBox();
    if (!box) throw new Error("hero block has no box");

    // Hold and move on the block body: Puck alone would start a drag here (> 200 ms / > 5 px). Now it does not.
    expect(await pressAndMove(page, { x: box.x + box.width / 2, y: box.y + 80 })).toBe(false);
    expect((await blockOrder(page)).slice(0, 2)).toEqual(["hero-home", "scenarios-home"]);

    // A slow press with a little jitter inside the block selects it.
    await page.mouse.move(box.x + 60, box.y + 90);
    await page.mouse.down();
    await page.mouse.move(box.x + 64, box.y + 93, { steps: 3 });
    await page.waitForTimeout(400);
    await page.mouse.up();
    const selected = canvas.locator('[class*="_DraggableComponent--isSelected_"]');
    await expect(selected).toHaveCount(1);
    expect((await blockOrder(page)).slice(0, 2)).toEqual(["hero-home", "scenarios-home"]);

    // The same gesture on the grip handle of the selected block starts Puck's drag.
    const handle = selected.getByRole("button", { name: "Перетащить блок" });
    await expect(handle).toBeVisible();
    const handleBox = await handle.boundingBox();
    if (!handleBox) throw new Error("grip handle has no box");
    expect(await pressAndMove(page, { x: handleBox.x + handleBox.width / 2, y: handleBox.y + handleBox.height / 2 })).toBe(true);
  });

  test("«Секции»: page order top to bottom; dragging a cell moves the section, a click opens it", async ({ page }) => {
    const canvas = await openPuck(page);
    const cells = page.locator(".puck-sections-cell");
    await expect(cells).toHaveCount(9);
    await expect(cells.first()).toContainText("Hero");

    // Drag «Pipeline» (03) into the top cell: it becomes the first section on the page.
    await cells.nth(2).dragTo(cells.first(), { targetPosition: { x: 40, y: 6 } });
    await expect.poll(async () => (await blockOrder(page)).slice(0, 3)).toEqual(["pipeline-home", "hero-home", "scenarios-home"]);
    await expect(cells.first()).toContainText("Pipeline");

    // A click opens the section's settings.
    await cells.nth(1).locator(".puck-sections-open").click();
    await expect(canvas.locator('[class*="_DraggableComponent--isSelected_"]')).toHaveCount(1);

    // Palette: a click on the left part adds the block at the end.
    await page.getByRole("button", { name: "Добавить блок" }).click();
    await page.locator(".puck-drawer-open", { hasText: "Отступ" }).last().click();
    // A section is selected (the second one): the new block goes right after it.
    await expect.poll(async () => (await blockOrder(page))[2]).toMatch(/^SpacerBlock-/);
  });

  test("palette: dragging ⠿ onto the canvas inserts the block", async ({ page }) => {
    const canvas = await openPuck(page);
    await page.getByRole("button", { name: "Добавить блок" }).click();
    const tile = page.locator('[data-testid="drawer-item:TextBlock"]');
    await tile.scrollIntoViewIfNeeded();
    const grip = await tile.locator(".puck-drawer-drag").boundingBox();
    const frame = await page.locator(".puck-studio-editor iframe").boundingBox();
    if (!grip || !frame) throw new Error("missing boxes");
    const before = await canvas.locator("[data-puck-component]").count();
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(grip.x + grip.width / 2 + 10, grip.y + grip.height / 2 + 2, { steps: 4 });
    await page.waitForTimeout(300);
    for (let step = 1; step <= 6; step += 1) {
      await page.mouse.move(grip.x + ((frame.x + 200 - grip.x) * step) / 6, grip.y + ((frame.y + 300 - grip.y) * step) / 6, { steps: 6 });
      await page.waitForTimeout(120);
    }
    await page.mouse.up();
    await expect.poll(() => canvas.locator("[data-puck-component]").count()).toBe(before + 1);
  });

  test("Hero settings: the 3D terrain on or off, its settings only with it (2026-12-06)", async ({ page }) => {
    const canvas = await openPuck(page);
    const hero = canvas.locator('[data-puck-component="hero-home"]');
    await hero.click({ position: { x: 20, y: 20 } });
    const textOnly = page.getByRole("radio", { name: "Ничего — текст на всю ширину" });
    const terrain = page.getByRole("radio", { name: "3D-рельеф", exact: true });
    const sceneMode = page.getByText("3D-рельеф: режим при открытии");
    await expect(hero.locator(".geo-scene-frame")).toHaveCount(1);
    await expect(sceneMode.first()).toBeAttached();
    await textOnly.check({ force: true });
    await expect(hero.locator(".hero-text-only")).toHaveCount(1);
    await expect(hero.locator(".geo-scene-frame")).toHaveCount(0);
    await expect(sceneMode).toHaveCount(0); // hidden without the 3D terrain
    await terrain.check({ force: true });
    await expect(hero.locator(".geo-scene-frame")).toHaveCount(1);
    await expect(sceneMode.first()).toBeAttached();
  });

  test("block background «Светлый» stays light in the dark site theme", async ({ page }) => {
    const canvas = await openPuck(page);
    const colors = await canvas.locator("body").evaluate((body) => {
      body.ownerDocument.documentElement.setAttribute("data-theme", "dark");
      const box = body.ownerDocument.createElement("div");
      box.className = "puck-layout";
      box.setAttribute("data-bg", "paper");
      box.innerHTML = '<section class="section"><div class="section-heading"><div><p class="eyebrow">E</p><h2>Заголовок</h2></div></div></section>';
      body.appendChild(box);
      const result = { bg: getComputedStyle(box).backgroundColor, heading: getComputedStyle(box.querySelector("h2")!).color };
      box.remove();
      return result;
    });
    expect(colors).toEqual({ bg: "rgb(249, 250, 244)", heading: "rgb(16, 19, 15)" });
  });

  test("«Секции»: ↑/↓ move a section; «Структура» is not duplicated on desktop", async ({ page }) => {
    await openPuck(page);
    await expect(page.getByText("Структура", { exact: true }).filter({ visible: true })).toHaveCount(0);
    const second = page.locator(".puck-sections-cell").nth(1);
    await second.hover();
    await second.getByRole("button", { name: /выше$/ }).click();
    await expect.poll(async () => (await blockOrder(page)).slice(0, 2)).toEqual(["scenarios-home", "hero-home"]);

    // «Блоки» is synced: the same numbers as «Секции».
    await page.getByRole("button", { name: "Добавить блок" }).click();
    await expect(page.locator('[data-testid="drawer-item:ScenarioGridBlock"] .puck-drawer-open b')).toHaveText("01");
    await expect(page.locator('[data-testid="drawer-item:HeroBlock"] .puck-drawer-open b')).toHaveText("02");
    await expect(page.locator('[data-testid="drawer-item:SpacerBlock"] .puck-drawer-open b')).toHaveText("+");
  });

  test("editor shell: no serious axe issues; Escape closes the preview and returns focus", async ({ page }) => {
    await openPuck(page);
    const axe = await new AxeBuilder({ page }).include(".puck-studio-page").exclude("iframe").exclude(".puck-studio-preview").analyze();
    const serious = axe.violations.filter((violation) => violation.impact === "serious" || violation.impact === "critical");
    expect(serious.map((violation) => `${violation.id}: ${violation.nodes.slice(0, 3).map((node) => node.target.join(" ")).join(" | ")}`)).toEqual([]);
    const open = page.getByRole("button", { name: "Предпросмотр" });
    await open.click();
    await expect(page.getByRole("dialog", { name: "Предпросмотр" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Предпросмотр" })).toHaveCount(0);
    await expect(open).toBeFocused();
  });

  test("move up/down buttons reorder the selected block", async ({ page }) => {
    const canvas = await openPuck(page);
    await canvas.locator('[data-puck-component="hero-home"]').click({ position: { x: 40, y: 60 } });
    // Hovered blocks render a hidden action bar too: always act on the selected one.
    const selected = canvas.locator('[class*="_DraggableComponent--isSelected_"]');
    await selected.getByRole("button", { name: "Ниже" }).click();
    await expect.poll(async () => (await blockOrder(page)).slice(0, 2)).toEqual(["scenarios-home", "hero-home"]);
    await selected.getByRole("button", { name: "Выше" }).click();
    await expect.poll(async () => (await blockOrder(page)).slice(0, 2)).toEqual(["hero-home", "scenarios-home"]);
  });

  test("editor chrome has no green and the outline is readable", async ({ page }) => {
    await openPuck(page);

    const result = await page.evaluate(() => {
      const greenish = Array.from(document.querySelectorAll(".puck-studio-page *")).filter((element) => {
        const style = getComputedStyle(element);
        return [style.color, style.backgroundColor, style.borderTopColor].some((value) => {
          const [r, g, b] = (value.match(/\d+(\.\d+)?/g) ?? []).map(Number);
          return g > 150 && g - r > 60 && g - b > 60;
        });
      }).length;
      const layer = document.querySelector(".puck-sections-open strong");
      return { greenish, layerColor: layer ? getComputedStyle(layer).color : "" };
    });
    expect(result.greenish).toBe(0);
    expect(result.layerColor).toBe("rgb(29, 29, 31)");
  });

  test("an image dropped on the canvas is uploaded and becomes an image block", async ({ page }) => {
    // The storage is mocked at the network level: token route and the Vercel Blob API.
    const payload = Buffer.from(JSON.stringify({ pathname: "studio/pages/plan.png", validUntil: Date.now() + 60_000 })).toString("base64");
    const clientToken = "vercel_blob_client_teststore_" + Buffer.from("signature." + payload).toString("base64");
    await page.route("**/api/admin/files/upload", (route) => route.fulfill({ json: { type: "blob.generate-client-token", clientToken } }));
    await page.route("https://vercel.com/api/blob/**", (route) =>
      route.fulfill({
        json: {
          url: "https://teststore.public.blob.vercel-storage.com/studio/pages/plan.png",
          downloadUrl: "https://teststore.public.blob.vercel-storage.com/studio/pages/plan.png?download=1",
          pathname: "studio/pages/plan.png",
          contentType: "image/png",
          contentDisposition: 'inline; filename="plan.png"',
        },
      }),
    );
    const canvas = await openPuck(page);
    await canvas.locator('[data-puck-component="cta-home"]').evaluate((block) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array([137, 80, 78, 71])], "plan.png", { type: "image/png" }));
      block.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: transfer }));
    });
    await expect(canvas.locator(".puck-image-block img")).toHaveAttribute("src", /plan\.png/, { timeout: 15_000 });
    expect((await blockOrder(page)).at(-1)).toMatch(/^ImageBlock-/);
  });

  test("cards: «← / →» and the grip reorder the pipeline steps right on the canvas", async ({ page }) => {
    const canvas = await openPuck(page);
    const steps = canvas.locator('[data-puck-component="pipeline-home"] [data-pk-cards="items"] > [data-pk-card]');
    await expect(steps).toHaveCount(4);
    const titles = () => steps.locator("h3").allTextContents();
    expect(await titles()).toEqual(["Задача", "Съёмка", "Обработка", "Результат"]);

    // The buttons work in the selected block (Puck keeps clicks from reaching an unselected one).
    await canvas.locator('[data-puck-component="pipeline-home"] h2').click();
    await expect(steps.first().locator(".pk-card-tools")).toHaveCSS("opacity", "1");
    await steps.first().getByRole("button", { name: "Переместить карточку позже" }).click();
    await expect.poll(titles).toEqual(["Съёмка", "Задача", "Обработка", "Результат"]);
    // The focus follows the card, so the keyboard can keep moving it.
    await page.keyboard.press("Enter");
    await expect.poll(titles).toEqual(["Съёмка", "Обработка", "Задача", "Результат"]);

    // The grip: drag the last step onto the first one.
    const grip = await steps.last().locator("[data-pk-card-grip]").boundingBox();
    const first = await steps.first().boundingBox();
    if (!grip || !first) throw new Error("no card box");
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2, { steps: 12 });
    await page.mouse.up();
    await expect.poll(titles).toEqual(["Результат", "Съёмка", "Обработка", "Задача"]);
  });

  test("pages: the picker opens contacts as in code and makes a new page by its address", async ({ page }) => {
    const canvas = await openPuck(page);
    const picker = page.getByRole("combobox", { name: /^Страница:/ });
    await expect(picker).toHaveValue("home");
    // Pages still built in code are listed but cannot be opened yet: an empty draft would replace them.
    await expect(picker.locator('option[value="services"]')).toBeDisabled();

    await picker.selectOption("contacts");
    await expect(page).toHaveURL(/[?&]page=contacts/);
    await expect(canvas.locator("h1")).toHaveText("Контакты", { timeout: 20_000 });
    await expect(canvas.getByText("Не знаете параметры? Перезвоним")).toBeVisible();

    await page.getByRole("combobox", { name: /^Страница:/ }).selectOption("__new__");
    const dialog = page.getByRole("dialog", { name: "Новая страница" });
    await dialog.getByLabel("Название").fill("Аэрофотосъёмка");
    await expect(dialog.getByLabel("Адрес на сайте")).toHaveValue("aerofotosemka");
    await dialog.getByLabel("Адрес на сайте").fill("services");
    await expect(dialog.getByRole("alert")).toHaveText(/занят/);
    await expect(dialog.getByRole("button", { name: "Создать" })).toBeDisabled();
    await dialog.getByLabel("Адрес на сайте").fill("aerofotosemka");
    await dialog.getByRole("button", { name: "Создать" }).click();
    await expect(page).toHaveURL(/[?&]page=aerofotosemka/);
    await expect(canvas.locator("h1")).toHaveText("Аэрофотосъёмка", { timeout: 20_000 });
    await expect(page.getByRole("combobox", { name: "Страница: Аэрофотосъёмка" })).toHaveValue("aerofotosemka");

    // Not published yet: the address answers 404, and the code version of /contacts stays.
    expect((await page.request.get("/aerofotosemka")).status()).toBe(404);
    expect((await page.request.get("/p/studio")).status()).toBe(404);
    expect(await (await page.request.get("/contacts")).text()).toContain("Контакты</h1>");
  });
});
