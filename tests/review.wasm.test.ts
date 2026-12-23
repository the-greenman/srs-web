// @vitest-environment node
/**
 * The Review queue against the REAL engine: method.srsj holds suggested problems and remedies, one
 * conversation with two vignettes, and an agent's link proposal. The queue lists them with their origin;
 * a tick, a deny, an agree and "I cannot review this" each take their ask out of it.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const bindings = path.resolve(__dirname, "../src/lib/srs_bindings");
const haveBindings = existsSync(path.join(bindings, "srs_bindings_bg.wasm"));
if (process.env.CI && !haveBindings) {
  it("real WASM bindings are present in CI", () => {
    throw new Error("src/lib/srs_bindings missing: run npm run fetch-bindings before vitest in CI");
  });
}

async function engine() {
  const dir = path.resolve(__dirname, "../node_modules/.cache/srs-real-bindings");
  mkdirSync(dir, { recursive: true });
  copyFileSync(path.join(bindings, "srs_bindings.js"), path.join(dir, "review.mjs"));
  const mod = await import(/* @vite-ignore */ path.join(dir, "review.mjs"));
  mod.initSync({ module: readFileSync(path.join(bindings, "srs_bindings_bg.wasm")) });
  return mod;
}
const fixture = () => readFileSync(path.join(__dirname, "../e2e/fixtures/method.srsj"), "utf8");

describe.skipIf(!haveBindings)("the review queue on the real engine", () => {
  it("lists every ask with its origin, and each answer takes its ask out of the queue", async () => {
    const review = await import("../src/lib/review/review.js");
    const repo = (await engine()).SrsRepository.load(fixture());
    repo.set_actor(JSON.stringify({ kind: "human", id: "local:owner" }));

    let m = review.loadReview(repo);
    const waiting = () => m.asks.filter((a) => !a.returned);
    expect(m.canReturn).toBe(true);
    const suggestions = waiting().filter((a) => a.kind === "suggestion");
    const comments = waiting().filter((a) => a.kind === "comment");
    expect(suggestions.length).toBeGreaterThanOrEqual(3);
    expect(comments).toHaveLength(1); // the agent's link proposal

    // A problem derived from the owner's words carries them, and its conversation.
    const sourced = suggestions.find((a) => a.origin.words.some((w) => w.direct))!;
    expect(sourced.origin.title).toBe("2026-10-28 · Suggestions nobody reads");
    expect(sourced.origin.words[0].words).toBe("The agents keep suggesting things and nobody reads the queue.");
    expect(sourced.origin.words[0].source).toBe("The owner, recorded verbatim.");
    expect(review.loadAskLinks(repo, sourced.subjectId).length).toBeGreaterThan(0);

    const before = waiting().length;
    review.tickAsk(repo, m, sourced);
    m = review.loadReview(repo);
    expect(waiting().some((a) => a.id === sourced.id)).toBe(false);

    const denied = waiting().find((a) => a.kind === "suggestion")!;
    review.denyAsk(repo, denied);
    m = review.loadReview(repo);
    expect(waiting().some((a) => a.id === denied.id)).toBe(false);

    review.answerAsk(repo, m.asks.find((a) => a.kind === "comment")!, "agree");
    m = review.loadReview(repo);
    expect(waiting().filter((a) => a.kind === "comment")).toHaveLength(0);

    const sentBack = waiting().find((a) => a.kind === "suggestion")!;
    review.returnAsk(repo, sentBack, "I cannot see what this is for");
    m = review.loadReview(repo);
    expect(m.asks.find((a) => a.id === sentBack.id)!.returned).toBe(true);
    expect(waiting().length).toBe(before - 4);
  });
});
