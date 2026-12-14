import { expect, test } from "@playwright/test";
import { assignUniqueClientIp } from "./helpers";

test.describe("homepage contact form", () => {
  test.beforeEach(async ({ page }) => {
    await assignUniqueClientIp(page); // the endpoint is rate limited per client IP
    await page.goto("/#contact");
  });

  test("shows field errors, requires consent and submits", async ({ page }) => {
    const form = page.locator(".contact-form");
    await form.scrollIntoViewIfNeeded();
    const submit = form.getByRole("button", { name: /Отправить/ });

    // WCAG 3.3.1: an empty form reports every problem at once, focus goes to the first one.
    await expect(form.getByText("Все поля обязательны для заполнения.")).toBeVisible();
    await submit.click();
    await expect(form.getByText("Укажите имя")).toBeVisible();
    await expect(form.getByText("Укажите номер телефона")).toBeVisible();
    await expect(form.getByText("Опишите задачу хотя бы в нескольких словах")).toBeVisible();
    await expect(form.getByText("Нужно согласие на обработку персональных данных")).toBeVisible();
    await expect(form.getByLabel("Имя", { exact: true })).toBeFocused();
    for (const label of ["Имя", "Телефон", "Задача"]) {
      await expect(form.getByLabel(label, { exact: true })).toHaveAttribute("aria-invalid", "true");
    }

    await form.getByLabel("Имя", { exact: true }).fill("Айгерим");
    await form.getByLabel("Телефон", { exact: true }).fill("123");
    await form.getByLabel("Задача", { exact: true }).fill("Топосъёмка участка 12 соток под ИЖС");
    await submit.click();
    await expect(form.getByText(/Проверьте номер/)).toBeVisible();
    await expect(form.getByText("Укажите имя")).toHaveCount(0);
    await expect(form.getByLabel("Телефон", { exact: true })).toBeFocused();

    await form.getByLabel("Телефон", { exact: true }).fill("+7 701 123 45 67");
    await submit.click();
    await expect(form.getByText("Нужно согласие на обработку персональных данных")).toBeVisible();
    await expect(form.getByRole("checkbox")).toBeFocused();

    await form.getByRole("checkbox").check();
    const sent = page.waitForResponse((response) => response.url().endsWith("/api/contact"));
    await submit.click();
    const response = await sent;
    expect(response.status()).toBe(200);
    expect(response.request().headers()["idempotency-key"]).toBeTruthy();
    expect(JSON.parse(response.request().postData() ?? "{}")).toMatchObject({ name: "Айгерим", consent: true, task: "Топосъёмка участка 12 соток под ИЖС" });

    // E2E runs without a database or Telegram: the form must not claim the request arrived.
    const body = await response.json();
    expect(body.persisted).toBe(false);
    await expect(page.getByRole("heading", { name: "Заявка не подтверждена" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Спасибо! Заявка отправлена" })).toHaveCount(0);
    await expect(page.getByText(/GEO-\d{6}-[0-9A-Z]{6}/)).toBeVisible();
    await page.getByRole("button", { name: "Отправить ещё" }).click();
    await expect(form.getByLabel("Имя", { exact: true })).toHaveValue("");
  });

  test("the consent checkbox has a readable label and the honeypot is hidden", async ({ page }) => {
    const checkbox = page.getByRole("checkbox", { name: /согласен.*персональных данных/i });
    await expect(checkbox).toBeVisible();
    // Off-screen for people, excluded from the accessibility tree, unreachable by Tab.
    const trap = page.locator('input[name="company"]');
    expect((await trap.boundingBox())?.x ?? 0).toBeLessThan(-1000);
    await expect(trap).toHaveAttribute("tabindex", "-1");
    await expect(page.getByRole("textbox", { name: "Компания" })).toHaveCount(0);
  });
});
