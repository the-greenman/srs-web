import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

/**
 * mixed-container.spec.ts — srs-web#483: a container holding a Tier-0 note (no `record` in
 * resolve_container_view) renders all its members. Fixture: build-mixed-container-fixture.sh.
 */
const FIXTURE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "fixtures",
  "mixed-container.srsj"
);

test("a container with a note and records lists every member, the note marked, and maps them all", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await page.locator('input[type="file"]#srsj-file').setInputFiles(FIXTURE);
  await expect(page.getByTestId("generic-srs-shell")).toBeVisible({ timeout: 30000 });

  // The navigation does not reach this container: it sits in the closed "Not in the navigation" group.
  await page.getByRole("button", { name: "Toggle Not in the navigation" }).click();
  await page.getByRole("button", { name: "Toggle Mixed bag" }).click();
  await expect(page.locator("[data-part=row]:is([data-kind=record],[data-kind=note])")).toHaveCount(4); // the root identity record, then the three members
  await expect(page.getByTestId("member-note-mark")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /A loose note/ })).toBeVisible();

  // A note opens as a note, without an error (it has no type to read).
  await page.locator("[data-part=label]", { hasText: "A loose note" }).click();
  await expect(
    page.getByRole("complementary", { name: "Record" }).getByRole("heading", { name: "A loose note" })
  ).toBeVisible();
  await expect(page.getByText(/failed to load record/)).toHaveCount(0);

  await page.locator("[data-part=label]", { hasText: "Mixed bag" }).click();
  await page.getByRole("button", { name: "Map", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Inspect A loose note/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Inspect paragraph/ })).toHaveCount(2);
  expect(errors).toEqual([]);
});
