import { expect, type Page } from "@playwright/test";
import { E2E_ADMIN_PASSWORD } from "../../playwright.config";

let counter = 0;

/**
 * Studio login is rate limited to 5 attempts per minute per client IP (keyed by
 * x-forwarded-for). Parallel tests would share one IP and lock each other out, so every
 * test that logs in presents its own client address.
 */
export async function assignUniqueClientIp(page: Page) {
  counter += 1;
  const ip = `198.18.${Math.floor(Math.random() * 250)}.${(counter % 250) + 1}`;
  await page.setExtraHTTPHeaders({ "x-forwarded-for": ip });
  return ip;
}

export async function signIn(page: Page) {
  await assignUniqueClientIp(page);
  await page.goto("/studio/login");
  await page.getByLabel("Пароль").fill(E2E_ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Войти" }).click();
  // Under the full parallel suite the login check can take longer than the default 10 s («Проверяем…»).
  await expect(page).toHaveURL(/\/studio$/, { timeout: 30_000 });
}
