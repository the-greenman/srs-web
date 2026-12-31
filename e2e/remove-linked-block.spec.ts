import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { type Page, expect, test } from "@playwright/test";
import { openPackageEditor } from "./helpers.js";

/**
 * A block that another record links to cannot be removed (srs-web#885): both editors that remove blocks
 * say why, name the record that links to it, and keep the block. What is stored is checked in
 * tests/remove-linked-block.wasm.test.ts.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** muSrs, where each block also derives from the one before it. */
async function openLinked(page: Page): Promise<void> {
  const srsj = JSON.parse(readFileSync(path.join(__dirname, "fixtures", "muSrs.srsj"), "utf8"));
  // biome-ignore lint/suspicious/noExplicitAny: a raw relation file
  const chain = Object.values(srsj.data).filter(
    (d: any) => d?.relationType === "precedes"
  ) as any[];
  chain.forEach((r, i) => {
    const relationId = `aaaaaaaa-0000-4000-8000-${String(i).padStart(12, "0")}`;
    srsj.data[`relations/${relationId}.json`] = {
      ...r,
      relationId,
      relationType: "derived-from",
      sourceInstanceId: r.targetInstanceId,
      targetInstanceId: r.sourceInstanceId,
    };
  });
  await page.goto("/");
  await expect(page.getByTestId("generic-file-picker")).toBeVisible({ timeout: 15000 });
  await page.locator('input[type="file"]#srsj-file').setInputFiles({
    name: "linked.srsj",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(srsj)),
  });
}

test("guides: a refused removal keeps the section and says why", async ({ page }) => {
  await openLinked(page);
  await openPackageEditor(page, "guides");
  await page.getByTestId("guides-guide-item").first().click();
  const rows = page.getByTestId("guides-section-item");
  await expect(rows.first()).toBeVisible();
  const before = await rows.allInnerTexts();
  const linking = await rows.nth(1).getByTestId("guides-section-heading").innerText();

  await rows.first().getByTestId("guides-section-remove").click();

  const notice = page.getByTestId("guides-remove-error");
  await expect(notice).toContainText("Not removed, because other records link to it");
  await expect(notice).toContainText(linking.trim());
  expect(await rows.allInnerTexts()).toEqual(before);

  // The next thing that works clears it.
  await rows.first().getByTestId("guides-section-down").click();
  await expect(notice).toHaveCount(0);
});

test("document editor: a refused removal keeps the block and says why", async ({ page }) => {
  await openLinked(page);
  await expect(page.getByTestId("generic-srs-shell")).toBeVisible();
  await page.getByRole("button", { name: /guide/i }).first().click();
  await expect(page.getByTestId("blueprint-document-editor")).toBeVisible();
  const blocks = page.locator(".bp-editor > .bp-editor__block");
  const before = await blocks.count();

  page.on("dialog", (d) => d.accept());
  await blocks.first().getByTestId("bp-block-remove").click();

  await expect(page.getByTestId("bp-editor-error")).toContainText(
    "Not removed, because other records link to it"
  );
  await expect(blocks).toHaveCount(before);
});
