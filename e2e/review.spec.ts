import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { openInspectorDrawer, openNavDrawer } from "./helpers";

/**
 * review.spec.ts — the Review editor over method.srsj: suggested records and an agent's link proposal
 * in one queue, grouped by the conversation they came from; an ask opens with the owner's words first;
 * a tick, and "I cannot review this", each take their ask out of the waiting queue.
 */
const FIXTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "method.srsj");

test("one queue, origin first, answered in place", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() =>
    localStorage.setItem(
      "srs-web.actor",
      JSON.stringify({ kind: "human", id: "local:owner", name: "Owner Person" })
    )
  );
  await page.goto("/");
  await expect(page.getByTestId("generic-file-picker")).toBeVisible({ timeout: 15000 });
  await page.locator('input[type="file"]#srsj-file').setInputFiles(FIXTURE);
  await openNavDrawer(page);
  await page.getByTestId("package-editor-review").click();

  const queue = page.getByTestId("review-queue");
  const asks = queue.getByTestId("review-ask");
  await expect(asks.first()).toBeVisible();
  const total = await asks.count();
  expect(total).toBeGreaterThanOrEqual(4);
  // suggestions and an agent's comment are in the same list
  await expect(queue.locator('[data-kind="suggestion"]').first()).toBeVisible();
  await expect(queue.locator('[data-kind="comment"]')).toHaveCount(1);
  // grouped by where they came from, with the owner's words under the conversation's title
  const conversation = queue.getByTestId("review-group").filter({ hasText: "Suggestions nobody reads" });
  await expect(conversation).toContainText("The agents keep suggesting things and nobody reads the queue.");

  await conversation.locator('[data-kind="suggestion"]').first().click();
  await openInspectorDrawer(page);
  const origin = page.getByTestId("review-origin");
  await expect(origin.getByTestId("actor-kind")).toHaveText("ai");
  await expect(origin.getByTestId("review-words").first()).toContainText("Derived from these words");
  await expect(origin).toContainText("The owner, recorded verbatim.");

  if (process.env.REVIEW_SHOT) await page.screenshot({ path: process.env.REVIEW_SHOT, fullPage: true });
  await page.getByTestId("review-tick").click();
  await expect(asks).toHaveCount(total - 1);

  // an ask with no origin says so, and can be sent back with a reason
  await queue.locator('[data-origin="none"]').getByTestId("review-ask").first().click();
  await openInspectorDrawer(page);
  await expect(page.getByTestId("review-no-origin")).toBeVisible();
  await page.getByTestId("review-cannot").click();
  await page.getByTestId("review-reason").fill("Nothing says where this came from");
  await page.getByTestId("review-send-back").click();
  await expect(asks).toHaveCount(total - 2);
  await expect(page.getByTestId("review-returned")).toHaveText("Sent back 1");
  expect(errors).toEqual([]);
});
