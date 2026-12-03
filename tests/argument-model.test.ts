import {
  type Edge,
  buildArgument,
  paragraphs,
  roleOf,
  shownAt,
  stagesOf,
  treeOf,
} from "$lib/argument/argument-model.js";
import { describe, expect, it } from "vitest";

/** A tiny graph: `[source, relationType, target]`, read from each end as the engine's neighbours do. */
function graph(triples: [string, string, string][]): (id: string) => Edge[] {
  return (id) =>
    triples.flatMap(([s, relationType, t]): Edge[] => [
      ...(s === id ? [{ id: t, label: t, direction: "out" as const, relationType }] : []),
      ...(t === id ? [{ id: s, label: s, direction: "in" as const, relationType }] : []),
    ]);
}
const members = (...ids: string[]) => ids.map((id) => ({ id, label: id.toUpperCase() }));

describe("argument-model", () => {
  it("reads a role from the relation and its direction", () => {
    expect(roleOf({ relationType: "evidences", direction: "in" })).toBe("support");
    expect(roleOf({ relationType: "evidences", direction: "out" })).toBeUndefined();
    expect(roleOf({ relationType: "depends-on", direction: "out" })).toBe("support");
    expect(roleOf({ relationType: "com.mudemocracy.argument/challenges", direction: "in" })).toBe(
      "counter"
    );
    expect(roleOf({ relationType: "challenges", direction: "in" })).toBe("counter");
    expect(roleOf({ relationType: "produces", direction: "in" })).toBeUndefined();
  });

  it("orders steps as given and takes what a step rests on out of the chain", () => {
    const edges = graph([
      ["a", "precedes", "p"],
      ["p", "precedes", "b"],
      ["b", "precedes", "c"],
      ["b", "depends-on", "p"], // the premise p supports b: not a step
      ["src", "evidences", "a"], // outside the container
      ["obj", "com.mudemocracy.argument/challenges", "b"],
      ["reply", "evidences", "obj"], // a support of the counter, one level down
      ["b", "com.mudemocracy.argument/produces", "c"],
      ["c", "derived-from", "elsewhere"],
    ]);
    const map = buildArgument("box", members("c", "b", "p", "a"), ["a", "p", "b", "c"], edges);
    expect(map.steps.map((s) => s.id)).toEqual(["a", "b", "c"]);
    const [a, b] = map.steps;
    expect(a.supports.map((n) => n.id)).toEqual(["src"]);
    expect(b.supports.map((n) => n.id)).toEqual(["p"]);
    expect(b.counters.map((n) => n.id)).toEqual(["obj"]);
    expect(b.counters[0].more).toBe(true); // depth 1 at chain level: its own support is below
    expect(b.links).toEqual([{ to: "c", relationType: "com.mudemocracy.argument/produces" }]);
    expect(map.unshown).toEqual([{ relationType: "derived-from", count: 1 }]);
  });

  it("zooms a step: supports and counters followed down, a cycle stopped", () => {
    const edges = graph([
      ["obj", "com.mudemocracy.argument/challenges", "b"],
      ["reply", "com.mudemocracy.argument/challenges", "obj"],
      ["b", "com.mudemocracy.argument/challenges", "reply"], // back round to the step
    ]);
    const t = treeOf({ id: "b", label: "B" }, edges);
    expect(t.counters[0].id).toBe("obj");
    expect(t.counters[0].counters[0].id).toBe("reply");
    expect(t.counters[0].counters[0].counters).toEqual([]);
  });

  it("keeps a step's section container as its drill target, and shows all when all rest on each other", () => {
    const edges = graph([
      ["x", "depends-on", "y"],
      ["y", "depends-on", "x"],
    ]);
    const map = buildArgument(
      "box",
      [
        { id: "x", label: "X", sectionContainerId: "inner" },
        { id: "y", label: "Y" },
      ],
      [],
      edges
    );
    expect(map.steps.map((s) => s.id)).toEqual(["x", "y"]);
    expect(map.steps[0].sectionContainerId).toBe("inner");
  });

  it("shows a record reached by two support edges once", () => {
    const edges = graph([
      ["x", "evidences", "s"],
      ["x", "com.mudemocracy.argument/measures", "s"],
    ]);
    const map = buildArgument("box", members("s"), ["s"], edges);
    expect(map.steps[0].supports.map((n) => n.id)).toEqual(["x"]);
  });

  it("never drops a member: a mutual pair beside a free step stays in the chain", () => {
    const edges = graph([
      ["x", "depends-on", "y"],
      ["y", "depends-on", "x"],
    ]);
    const map = buildArgument("box", members("free", "x", "y"), ["free", "x", "y"], edges);
    expect(map.steps.map((s) => s.id)).toEqual(["free", "x", "y"]);
  });

  it("keeps the drill target of a member that became a support", () => {
    const edges = graph([["b", "depends-on", "a"]]);
    const map = buildArgument(
      "box",
      [
        { id: "a", label: "A", sectionContainerId: "inner" },
        { id: "b", label: "B" },
      ],
      ["a", "b"],
      edges
    );
    expect(map.steps.map((s) => s.id)).toEqual(["b"]);
    expect(map.sections).toEqual({ a: "inner" });
  });

  it("reads a telling as written: every entry a step, its notes the teller's words", () => {
    const edges = graph([["b", "depends-on", "a"]]);
    const map = buildArgument(
      "t",
      [{ id: "intro", label: "Intro", note: true }, ...members("a", "b")],
      ["intro", "a", "b"],
      edges,
      1,
      true
    );
    expect(map.telling).toBe(true);
    expect(map.steps.map((s) => s.id)).toEqual(["intro", "a", "b"]);
    expect(map.steps.map((s) => !!s.prose)).toEqual([true, false, false]);
  });

  it("breaks a record's text where it breaks lines or turns in capitals", () => {
    expect(
      paragraphs(
        "Depth is the thing. BUT DEPTH DOES NOT BUY DURATION, and so on. It lasted.\nNext line."
      )
    ).toEqual([
      "Depth is the thing.",
      "BUT DEPTH DOES NOT BUY DURATION, and so on. It lasted.",
      "Next line.",
    ]);
    expect(paragraphs("An AI tool. A UK law.")).toEqual(["An AI tool. A UK law."]);
  });

  it("walks the overview, then each step, its for, its against; future stages hidden", () => {
    const n = (s: number, c: number) => ({
      supports: Array(s).fill(null),
      counters: Array(c).fill(null),
    });
    const stages = stagesOf([n(1, 1), n(0, 0), n(0, 2)]);
    expect(stages.map((s) => `${s.step}:${s.part}`)).toEqual([
      "-1:overview",
      "0:step",
      "0:support",
      "0:counter",
      "1:step",
      "2:step",
      "2:counter",
    ]);
    expect(shownAt(stages, 2, 0, "support")).toBe(true);
    expect(shownAt(stages, 2, 0, "counter")).toBe(false);
    expect(shownAt(stages, 2, 1, "step")).toBe(false);
    expect(shownAt(stages, 6, 2, "counter")).toBe(true);
  });
});
