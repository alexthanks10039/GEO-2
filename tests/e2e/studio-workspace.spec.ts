import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

// The native Studio workspace (/studio): selecting what is in the preview. Desktop only — the workspace is a desktop tool.
test.describe("studio workspace: selection", () => {
  test("a click in the preview opens the element's settings; a click on a layer selects it (debug list 7, 26)", async ({ page, isMobile }) => {
    test.skip(isMobile, "Studio is a desktop tool");
    await signIn(page);
    const preview = page.frameLocator("iframe[title='Malaya Studio preview']");
    const inspector = page.locator(".studio-v2-inspector, aside").last();
    await expect(inspector).toContainText("Выбери элемент");

    await preview.locator("h1").first().click();
    await expect(inspector).toContainText("INSPECTOR");
    await expect(preview.locator(".studio-frame-selected")).toHaveCount(1);

    await page.locator(".studio-v2-layer-select", { hasText: "footer" }).first().click();
    await expect(inspector).toContainText("<footer>");
    await expect(preview.locator("footer.studio-frame-selected")).toHaveCount(1);
  });

  test("every layer has its own id: no two layers point at one element", async ({ page, isMobile }) => {
    test.skip(isMobile, "Studio is a desktop tool");
    await signIn(page);
    await expect(page.locator(".studio-v2-layer-select").first()).toBeVisible();
    const ids = await page.locator("[data-studio-layer-id]").evaluateAll((items) => items.map((item) => item.getAttribute("data-studio-layer-id")));
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("a colour typed quickly does not flash other colours on the way (debug list 24)", async ({ page, isMobile }) => {
    test.skip(isMobile, "Studio is a desktop tool");
    await signIn(page);
    const preview = page.frameLocator("iframe[title='Malaya Studio preview']");
    await preview.locator("h1").first().click();
    await page.getByRole("button", { name: /Внешний вид/ }).click();
    const background = page.locator("label.studio-v2-field", { hasText: /^Фон/ }).locator("input");
    await expect(background).toHaveValue("transparent");
    const selected = preview.locator(".studio-frame-selected");
    const before = await selected.evaluate((element) => getComputedStyle(element).backgroundColor);
    await background.fill("");
    await background.pressSequentially("#22c");
    await expect(background).toHaveValue("#22c");
    expect(await selected.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(before); // «#22c» would be blue
    await background.pressSequentially("55e");
    await expect.poll(() => selected.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe("rgb(34, 197, 94)");
  });
});
