import { expect, test } from "@playwright/test";

test.describe("calculator → lead", () => {
  test("completes the 4-step flow and submits a lead", async ({ page }) => {
    await page.goto("/calculator");
    await expect(page.getByText("Шаг 1 из 4")).toBeVisible();
    // Regression: `.progress div{height:5px;overflow:hidden}` also hit `.progress-head` and clipped the label.
    const head = await page.locator(".progress-head").boundingBox();
    expect(head?.height ?? 0).toBeGreaterThanOrEqual(9);

    await page.getByRole("button", { name: /Лазерное сканирование/ }).click();
    await expect(page.getByRole("button", { name: /Лазерное сканирование/ })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: /Далее/ }).click();

    // Regression: the field used to clamp on every keystroke, so "5000" could not be typed.
    const area = page.getByLabel("Площадь, м²");
    await area.fill("");
    await area.pressSequentially("5000");
    await expect(area).toHaveValue("5000");
    await area.blur();
    await expect(area).toHaveValue("5000");
    await page.getByRole("button", { name: /Далее/ }).click();

    await page.getByRole("button", { name: "Лес" }).click();
    await page.getByRole("button", { name: "Срочно", exact: true }).click();
    await page.getByLabel("Формат результата").selectOption("E57");
    await page.getByRole("button", { name: /Далее/ }).click();

    await expect(page.getByText("Шаг 4 из 4")).toBeVisible();
    const submit = page.getByRole("button", { name: /Отправить заявку/ });
    await submit.click();
    await expect(page.locator(".calc-error")).toContainText(/номер телефона/);

    await page.getByLabel("Телефон").fill("+7 701 555 44 33");
    const leadResponse = page.waitForResponse((response) => response.url().endsWith("/api/leads"));
    await submit.click();
    const response = await leadResponse;
    expect(response.status()).toBe(200);
    expect(response.request().headers()["idempotency-key"]).toBeTruthy();
    const body = await response.json();

    await expect(page.getByRole("heading", { name: "Предварительный расчёт готов" })).toBeVisible();
    await expect(page.getByText(`Заявка ${body.leadId}`)).toBeVisible();
    expect(body.leadId).toMatch(/^GEO-\d{6}-[0-9A-Z]{6}$/);

    // UX-5: E2E runs without a database or Telegram, so the screen must not claim delivery
    // and must offer the callback form as a fallback channel.
    expect(body.persisted).toBe(false);
    await expect(page.getByText("Заявка отправлена без подтверждения")).toBeVisible();
    await expect(page.getByRole("status")).toContainText(/продублируйте заявку/);
    await page.getByRole("link", { name: /Заказать обратный звонок/ }).click();
    await expect(page).toHaveURL(/\/contacts#contact$/);
    await expect(page.getByRole("heading", { name: /Перезвоним/ })).toBeVisible();
  });

  test("preselects the method passed from a service page (UX-2)", async ({ page }) => {
    await page.goto("/services/lazernoe-skanirovanie");
    await page.getByRole("link", { name: /Рассчитать задачу/ }).click();
    await expect(page).toHaveURL(/\/calculator\?type=/);
    await expect(page.getByRole("button", { name: /Лазерное сканирование/ })).toHaveAttribute("aria-pressed", "true");

    // An unknown type falls back to the first method instead of breaking the step.
    await page.goto("/calculator?type=" + encodeURIComponent("Несуществующая работа"));
    await expect(page.getByRole("button", { name: /Топографическая съёмка/ })).toHaveAttribute("aria-pressed", "true");
  });

  test("clamps out-of-range area on blur", async ({ page }) => {
    await page.goto("/calculator");
    await page.getByRole("button", { name: /Далее/ }).click();
    const area = page.getByLabel("Площадь, м²");
    await area.fill("10");
    await area.blur();
    await expect(area).toHaveValue("100");
    await area.fill("99999999");
    await area.press("Enter");
    await expect(area).toHaveValue("500000");
  });

  test("live estimate reacts to inputs", async ({ page }) => {
    await page.goto("/calculator");
    const summary = page.locator(".calculator-summary strong").first();
    const before = await summary.textContent();
    await page.getByRole("button", { name: /Лазерное сканирование/ }).click();
    await expect(summary).not.toHaveText(before ?? "");
  });
});
