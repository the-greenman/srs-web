import { describe, expect, it } from "vitest";
import { documentWriteGuard, kindPolicy } from "../src/lib/document-kinds.js";
import { ESSAY_POLICY } from "../src/lib/essay/essay-document.js";

const ids = {
  anchorId: "a",
  containerId: "c",
  stateId: "s",
  draftContainerId: "d",
  binContainerId: "b",
};

describe("document kinds: agent policy", () => {
  it("reads the policy from the Composition's tags", () => {
    expect(kindPolicy(["document"])).toEqual({ agentsWrite: false, fillOnlyFields: [] });
    expect(kindPolicy(["document", "agents-write", "fill-only:beat_title"])).toEqual({
      agentsWrite: true,
      fillOnlyFields: ["beat_title"],
    });
  });
  it("ignores malformed fill-only tags and trims names", () => {
    expect(kindPolicy(["fill-only:", "fill-only: beat_title "]).fillOnlyFields).toEqual([
      "beat_title",
    ]);
  });
  it("is the essay rule when tagged like the essay (decision 82fbca88)", () => {
    expect(kindPolicy(["document", "fill-only:paragraph_title"])).toEqual(ESSAY_POLICY);
  });
  it("locks the document, draft and Bin without agents-write; only anchor and state with it", () => {
    expect(documentWriteGuard(ids, ESSAY_POLICY)).toEqual({
      containerIds: ["c", "d", "b"],
      instanceIds: ["a", "s"],
      fillOnlyFields: ["paragraph_title"],
    });
    expect(documentWriteGuard(ids, { agentsWrite: true, fillOnlyFields: [] })).toEqual({
      containerIds: [],
      addOnlyContainerIds: ["c", "d", "b"],
      instanceIds: ["a", "s"],
      fillOnlyFields: [],
    });
  });
  it("always lists the anchor and container, so an unresolved id fails closed in the engine", () => {
    expect(documentWriteGuard({ anchorId: "", containerId: "" }, ESSAY_POLICY)).toMatchObject({
      containerIds: [""],
      instanceIds: [""],
    });
  });
  it("leaves out areas a document does not have yet", () => {
    expect(documentWriteGuard({ anchorId: "a", containerId: "c" }, ESSAY_POLICY)).toEqual({
      containerIds: ["c"],
      instanceIds: ["a"],
      fillOnlyFields: ["paragraph_title"],
    });
  });
});
