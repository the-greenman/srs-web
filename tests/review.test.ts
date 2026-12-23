import { describe, expect, it } from "vitest";
import type { Comment } from "../src/lib/comments.js";
import { CANNOT_REVIEW, buildReview, noteWords } from "../src/lib/review/review.js";
import type { ReviewContainer, ReviewInput } from "../src/lib/review/review.js";
import type { NoteInstance, SrsRecord, SrsRelation } from "../src/lib/srs-client.js";

const agent = { kind: "ai" as const, id: "agent:scout", name: "Scout" };
const owner = { kind: "human" as const, id: "local:owner", name: "Owner" };
const rec = (instanceId: string, title: string, extra: Partial<SrsRecord> = {}): SrsRecord =>
  ({ instanceId, typeId: "t", typeVersion: 1, typeName: "decision", fieldValues: { title }, displayLabel: title, createdBy: agent, createdAt: "2026-12-09T10:00:00Z", ...extra }) as SrsRecord;
const note = (instanceId: string, title: string, tags: string[], sections: NoteInstance["sections"]): NoteInstance => ({ instanceId, title, tags, sections });
const derived = (from: string, to: string): SrsRelation => ({ relationId: `${from}>${to}`, relationType: "derived-from", sourceInstanceId: from, targetInstanceId: to });
const box = (containerId: string, title: string, memberIds: string[], isConversation = false): ReviewContainer => ({ containerId, title, memberIds, isConversation });
const comment = (id: string, kind: string, text: string, extra: Partial<Comment> = {}): Comment => ({ id, text, kind, createdAt: "2026-12-10T10:00:00Z", author: agent, ...extra });

const input = (over: Partial<ReviewInput> = {}): ReviewInput => ({
  records: [
    rec("d1", "Ask only what I can review", { lifecycle: "proposed" }),
    rec("d2", "Already ratified", { lifecycle: "ratified" }),
    rec("d3", "A design question nobody sourced", { lifecycle: "proposed" }),
    rec("p1", "Affirmation is too hard", { typeName: "problem" }),
    rec("p2", "Already affirmed", { typeName: "problem" }),
    rec("p2f", "Already affirmed", { typeName: "problem", createdBy: owner }),
    rec("p3", "Set aside", { typeName: "problem" }),
    rec("r1", "A remedy two steps from the words", { typeName: "remedy" }),
  ],
  notes: [
    note("conv", "Conversation 2026-12-09", ["conversation"], [{ name: "identity", content: "About the desk." }]),
    note("v1", "Vignette: asked what I cannot review", ["vignette"], [{ name: "verbatim", content: "If I cannot review a thing, I cannot be asked to review it." }, { name: "context", content: "The owner, 2026-12-09." }]),
    note("v2", "Vignette: too hard", ["vignette"], [{ name: "narrative", content: "The affirmation system is still too hard." }]),
  ],
  derivedFrom: [derived("p1", "v2"), derived("p2f", "p2"), derived("r1", "p1")],
  containers: [
    box("c-conv", "Conversation 2026-12-09", ["conv", "v1", "v2", "d1"], true),
    box("c-sug", "Suggestions", ["p1", "p2", "p3", "r1"]),
    box("c-aff", "Affirmed", ["p2f"]),
    box("c-set", "Set aside", ["p3"]),
    box("c-log", "Decision log", ["d1", "d3"]),
  ],
  decisionContainers: { suggestions: "c-sug", affirmed: "c-aff", setAside: "c-set" },
  comments: {},
  canReturn: true,
  ...over,
});

describe("noteWords", () => {
  it("reads the words from narrative, verbatim or words, never from the source section", () => {
    const n = (name: string) => note("n", "", [], [{ name: "source", content: "who" }, { name, content: "said" }]);
    for (const name of ["narrative", "verbatim", "words", "anything"]) expect(noteWords(n(name))).toBe("said");
    expect(noteWords(note("n", "", [], []))).toBe("");
  });
});

describe("buildReview", () => {
  it("queues proposed decisions and open suggestions, and nothing already answered", () => {
    const m = buildReview(input());
    expect(m.asks.map((a) => [a.id, a.kind]).sort()).toEqual([
      ["d1", "decision"],
      ["d3", "decision"],
      ["p1", "suggestion"],
      ["r1", "suggestion"],
    ]);
  });

  it("gives a derived record the words it comes from, and the conversation that holds them", () => {
    const p1 = buildReview(input()).asks.find((a) => a.id === "p1")!;
    expect(p1.origin.key).toBe("c-conv");
    expect(p1.origin.words).toEqual([
      { id: "v2", title: "Vignette: too hard", words: "The affirmation system is still too hard.", source: "", direct: true },
    ]);
    expect(p1.madeBy).toEqual(agent);
  });

  it("follows derived-from through a record to the words", () => {
    const r1 = buildReview(input()).asks.find((a) => a.id === "r1")!;
    expect(r1.origin.via).toEqual([{ id: "p1", label: "Affirmation is too hard" }]);
    expect(r1.origin.words.map((w) => [w.id, w.direct])).toEqual([["v2", true]]);
  });

  it("shows a conversation member the conversation's words, marked as not derived", () => {
    const d1 = buildReview(input()).asks.find((a) => a.id === "d1")!;
    expect(d1.origin.title).toBe("Conversation 2026-12-09");
    expect(d1.origin.words.map((w) => [w.id, w.direct])).toEqual([["v1", false], ["v2", false]]);
    expect(d1.origin.words[0].source).toBe("The owner, 2026-12-09.");
    // the conversation is the origin, not a place; the decision containers are neither
    expect(d1.places).toEqual([{ containerId: "c-log", title: "Decision log" }]);
  });

  it("says so when nothing links an ask to anyone's words, and groups it last", () => {
    const m = buildReview(input());
    expect(m.asks.find((a) => a.id === "d3")!.origin).toMatchObject({ key: "", title: "No origin recorded", words: [] });
    expect(m.groups.map((g) => [g.key, g.asks.length])).toEqual([["c-conv", 3], ["", 1]]);
  });

  it("queues an agent's unanswered suggestion, question and open task; not an answered or a person's comment", () => {
    const m = buildReview(
      input({
        comments: {
          d2: [
            comment("k1", "suggestion", "**Sharpen** the statement.\nMore."),
            comment("k2", "suggestion", "Answered", { verdict: "agree" }),
            comment("k3", "question", "Mine", { author: owner }),
            comment("k4", "task", "Open task", { task: { state: "open" } }),
            comment("k5", "task", "Done task", { task: { state: "done" } }),
            comment("k6", "evidence", "Not an ask"),
          ],
        },
      })
    );
    const asks = m.asks.filter((a) => a.kind === "comment");
    expect(asks.map((a) => a.id).sort()).toEqual(["k1", "k4"]);
    const k1 = asks.find((a) => a.id === "k1")!;
    expect(k1).toMatchObject({ title: "Sharpen the statement.", subjectId: "d2", subjectLabel: "Already ratified", commentKind: "suggestion" });
  });

  it("takes an ask the person sent back out of the queue's waiting side", () => {
    const sentBack = comment("o1", "objection", `${CANNOT_REVIEW}: a code design`, { author: owner });
    const m = buildReview(input({ comments: { d3: [sentBack], d1: [comment("o2", "objection", "I object", { author: owner })] } }));
    expect(m.asks.filter((a) => a.returned).map((a) => a.id)).toEqual(["d3"]);
  });
});
