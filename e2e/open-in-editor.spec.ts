import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { READ_DEFAULT } from "../playwright.config";
import { openMenu, openRead } from "./helpers.js";

test.use({ storageState: READ_DEFAULT });

/**
 * open-in-editor.spec.ts — srs-web#691: Read offers the editor shaped to the record in view
 * (Open in <Editor>), and Go lists every usable editor beside Explorer.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const ESSAY = path.join(here, "..", "public", "examples", "on-small-democracy.srsj");
const ESSAY_CONTAINER = "c4b0c11c-3ada-428a-8f6e-78a82e653e9b";
const ESSAY_ID = "ae3d5221-b2ac-4ae8-a180-d90f84f49435";
const SPEC = path.join(here, "fixtures", "srs-spec.srs");

test("an essay's Read page offers Open in Essay; the click lands in the essay editor and Back returns", async ({ page }) => {
  await page.goto("/");
  await page.locator('input[type="file"]#srsj-file').setInputFiles(ESSAY);
  await expect(page.getByTestId("generic-srs-shell")).toBeVisible({ timeout: 30000 });
  await openRead(page);
  // Go lists the usable editors beside Explorer
  await openMenu(page, "Go");
  await expect(page.getByTestId("go-editor-essay")).toBeVisible();
  await page.keyboard.press("Escape");
  // the essay's own page (its container, the essay record)
  await page.evaluate(([c, id]) => { location.hash = `read=${c}&id=${id}`; }, [ESSAY_CONTAINER, ESSAY_ID]);
  const button = page.getByTestId("read-open-in-essay");
  await expect(button).toBeVisible();
  await button.click();
  await expect(page.locator(".essay-shell__page")).toBeVisible({ timeout: 15000 });
  expect(decodeURIComponent(page.url())).toContain(ESSAY_ID);
  await page.goBack();
  await expect(page.getByTestId("read-shell")).toBeVisible();
});

test("a page whose record matches no offered editor shows no button, and Go lists none", async ({ page }) => {
  await page.goto("/");
  await page.locator('input[type="file"]#srsj-file').setInputFiles(SPEC);
  await expect(page.getByTestId("read-shell")).toBeVisible({ timeout: 30000 });
  await expect(page.locator('[data-testid^="read-open-in-"]')).toHaveCount(0);
  await openMenu(page, "Go");
  await expect(page.locator('[data-testid^="go-editor-"]')).toHaveCount(0);
});
