import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { type Page, expect, test } from "@playwright/test";

/**
 * recent-local.spec.ts — folders and files on this device in "Favourites and recent" (srs-web#662, #663).
 * Only the system dialog is replaced: the picker answers with the browser's own handles, on its private
 * file system, so storing a handle, comparing two and reopening after a reload are all real.
 */
const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");
const EXPLODED = path.join(FIXTURES, "exploded");
const tree = readdirSync(EXPLODED, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f): [string, string] => {
    const full = path.join(f.parentPath, f.name);
    return [path.relative(EXPLODED, full), readFileSync(full, "utf8")];
  });

type Win = Window & { __pick: string };

/** Put `files` on the private file system, and let `window.__pick` name what the next dialog returns. */
async function setup(page: Page, files: [string, string | number[]][]): Promise<void> {
  await page.addInitScript(() => {
    const at = async (full: string, file: boolean) => {
      const parts = full.split("/");
      let dir = await navigator.storage.getDirectory();
      for (const p of file ? parts.slice(0, -1) : parts) dir = await dir.getDirectoryHandle(p);
      return file ? dir.getFileHandle(parts.at(-1) as string) : dir;
    };
    const w = window as unknown as Record<string, unknown> & Win;
    w.showDirectoryPicker = () => at(w.__pick, false);
    w.showOpenFilePicker = async () => [await at(w.__pick, true)];
  });
  await home(page);
  await page.evaluate(async (all) => {
    for (const [full, text] of all) {
      const parts = full.split("/");
      let dir = await navigator.storage.getDirectory();
      for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p, { create: true });
      const out = await (
        await dir.getFileHandle(parts.at(-1) as string, { create: true })
      ).createWritable();
      await out.write(typeof text === "string" ? text : new Uint8Array(text));
      await out.close();
    }
  }, files);
}

async function home(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page.getByTestId("generic-file-picker")).toBeVisible({ timeout: 15000 });
}

const pick = (page: Page, full: string) =>
  page.evaluate((p) => {
    (window as unknown as Win).__pick = p;
  }, full);

const row = (page: Page) => page.getByTestId("recent-item");

/** The save is not awaited by the open, so wait for it before leaving the page. */
const saved = (page: Page, count: number) =>
  expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const open = indexedDB.open("srs-web-recent", 1);
            open.onupgradeneeded = () => open.transaction?.abort();
            open.onerror = () => resolve(0);
            open.onsuccess = () => {
              const req = open.result.transaction("lists").objectStore("lists").get("repos");
              req.onsuccess = () => {
                open.result.close();
                resolve(req.result?.length ?? 0);
              };
            };
          })
      )
    )
    .toBe(count);

test("two folders of one name are two entries, each with its own star, and reopen after a reload", async ({
  page,
}) => {
  await setup(
    page,
    ["one/context", "two/context"].flatMap((d) =>
      tree.map(([p, t]): [string, string] => [`${d}/${p}`, t])
    )
  );
  for (const [n, dir] of ["one/context", "two/context", "two/context"].entries()) {
    await pick(page, dir);
    await page.getByTestId("source-local-folder").click();
    await expect(page.getByTestId("generic-srs-shell")).toBeVisible({ timeout: 15000 });
    await saved(page, Math.min(n + 1, 2));
    await home(page);
    await expect(row(page)).toHaveCount(Math.min(n + 1, 2));
    if (n === 0) {
      await page.getByTestId("recent-star").click();
      await expect(page.getByTestId("recent-star")).toHaveAttribute("aria-pressed", "true");
    }
  }
  const stars = page.getByTestId("recent-star");
  await expect(stars.nth(0)).toHaveAttribute("aria-pressed", "true");
  await expect(stars.nth(1)).toHaveAttribute("aria-pressed", "false");
  await expect(row(page).first()).toContainText("context · on this device");

  await row(page).first().getByRole("button").first().click();
  await expect(page.getByTestId("generic-srs-shell")).toBeVisible({ timeout: 15000 });
});

for (const name of ["sample.srsj", "pagetest.srs"])
  test(`${name} opened with the one Open control is remembered; once deleted it says so and can be removed`, async ({
    page,
  }) => {
    await setup(page, [[name, [...readFileSync(path.join(FIXTURES, name))]]]);
    await pick(page, name);
    await page.locator("label.source-chooser__primary").click();
    await expect(page.getByTestId("generic-srs-shell")).toBeVisible({ timeout: 15000 });

    await saved(page, 1);
    await home(page);
    await row(page).getByRole("button").first().click();
    await expect(page.getByTestId("generic-srs-shell")).toBeVisible({ timeout: 15000 });

    await home(page);
    await page.evaluate(async (n) => (await navigator.storage.getDirectory()).removeEntry(n), name);
    await row(page).getByRole("button").first().click();
    await expect(page.getByTestId("recent-error")).toContainText("moved or deleted");
    await page.getByTestId("recent-remove").click();
    await expect(row(page)).toHaveCount(0);
  });
