import { describe, expect, it } from "vitest";
import { addressFor, editorsFor, usableEditors } from "../src/lib/editors/open-in.js";
import { EDITORS, type OfferedEditor } from "../src/lib/editors/registry.js";

const essay = EDITORS.find((e) => e.id === "essay")!;
const site = EDITORS.find((e) => e.id === "site")!;
const offered: OfferedEditor[] = [
  { editor: essay, unmet: null },
  { editor: site, unmet: { reason: "Needs website package" } },
];

describe("open-in (srs-web#691)", () => {
  it("lists only usable editors", () => {
    expect(usableEditors(offered).map((e) => e.id)).toEqual(["essay"]);
  });
  it("matches a record's type to an editor's entry type", () => {
    expect(editorsFor(offered, essay.entryTypeId).map((e) => e.id)).toEqual(["essay"]);
  });
  it("offers nothing for an unmatched type, a note, or an unusable editor", () => {
    expect(editorsFor(offered, "00000000-0000-0000-0000-000000000000")).toEqual([]);
    expect(editorsFor(offered, undefined)).toEqual([]);
    expect(editorsFor(offered, site.entryTypeId)).toEqual([]);
  });
  it("addresses the essay editor by essayId; an editor with no address gets none", () => {
    expect(addressFor(essay, "abc")).toEqual({ essayId: "abc" });
    expect(addressFor(site, "abc")).toBeUndefined();
  });
});
