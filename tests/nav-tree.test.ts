import { describe, expect, it } from "vitest";
import {
  type NavTreeNode,
  type StructureContainer,
  UNREACHED_ID,
  ancestorsOf,
  buildStructureNodes,
  filterOptions,
  keyNavigate,
  loadExpanded,
  locateNode,
  saveExpanded,
  visibleRows,
} from "../src/lib/nav-tree";

const nodes: NavTreeNode[] = [
  { id: "a", label: "Articles", parentId: null },
  { id: "a1", label: "Intro", parentId: "a" },
  { id: "a2", label: "Method", parentId: "a" },
  { id: "a2x", label: "Deep note", parentId: "a2" },
  { id: "b", label: "Roles", parentId: null, lazy: true },
];
const ids = (rows: { node: { id: string } }[]) => rows.map((r) => r.node.id);

describe("visibleRows", () => {
  it("shows only roots when nothing is expanded", () => {
    expect(ids(visibleRows(nodes, new Set()))).toEqual(["a", "b"]);
  });
  it("shows children of expanded nodes with their level", () => {
    const rows = visibleRows(nodes, new Set(["a", "a2"]));
    expect(ids(rows)).toEqual(["a", "a1", "a2", "a2x", "b"]);
    expect(rows.map((r) => r.level)).toEqual([0, 1, 1, 2, 0]);
  });
  it("treats a lazy node as expandable with no children yet", () => {
    const row = visibleRows(nodes, new Set()).find((r) => r.node.id === "b");
    expect(row?.expandable).toBe(true);
    expect(row?.expanded).toBe(false);
  });
  it("filter keeps matches and auto-expands their ancestors", () => {
    const rows = visibleRows(nodes, new Set(), "deep");
    expect(ids(rows)).toEqual(["a", "a2", "a2x"]);
    expect(rows.filter((r) => r.expandable).every((r) => r.expanded)).toBe(true);
  });
  it("blank filter is no filter", () => {
    expect(ids(visibleRows(nodes, new Set(), "  "))).toEqual(["a", "b"]);
  });
});

describe("ancestorsOf", () => {
  it("lists nearest first and survives a cycle", () => {
    expect(ancestorsOf(nodes, "a2x")).toEqual(["a2", "a"]);
    const cyc: NavTreeNode[] = [
      { id: "x", label: "x", parentId: "y" },
      { id: "y", label: "y", parentId: "x" },
    ];
    expect(ancestorsOf(cyc, "x")).toEqual(["y"]);
  });
});

describe("keyNavigate", () => {
  const rows = visibleRows(nodes, new Set(["a"]));
  it("moves down, up, home, end, clamped", () => {
    expect(keyNavigate(rows, "a", "ArrowDown").focus).toBe("a1");
    expect(keyNavigate(rows, "a", "ArrowUp").focus).toBe("a");
    expect(keyNavigate(rows, "a1", "End").focus).toBe("b");
    expect(keyNavigate(rows, "b", "ArrowDown").focus).toBe("b");
    expect(keyNavigate(rows, "b", "Home").focus).toBe("a");
  });
  it("right opens, then enters; left closes, then goes to the parent", () => {
    expect(keyNavigate(rows, "b", "ArrowRight").toggle).toEqual({ id: "b", open: true });
    expect(keyNavigate(rows, "a", "ArrowRight").focus).toBe("a1");
    expect(keyNavigate(rows, "a1", "ArrowLeft").focus).toBe("a");
    expect(keyNavigate(rows, "a", "ArrowLeft").toggle).toEqual({ id: "a", open: false });
  });
  it("is empty on no rows", () => {
    expect(keyNavigate([], null, "ArrowDown")).toEqual({});
  });
});

describe("persistence", () => {
  it("round-trips and tolerates garbage and a missing store", () => {
    const mem = new Map<string, string>();
    const store = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
    };
    saveExpanded("k", new Set(["b", "a"]), store);
    expect([...loadExpanded("k", store)]).toEqual(["a", "b"]);
    mem.set("k", "{not json");
    expect(loadExpanded("k", store).size).toBe(0);
    expect(loadExpanded("k", undefined).size).toBe(0);
    expect(() => saveExpanded("k", new Set(), undefined)).not.toThrow();
  });
});

describe("filterOptions", () => {
  it("filters case-insensitively and keeps order", () => {
    const o = [{ label: "Alpha essay" }, { label: "Beta" }, { label: "alphabet" }];
    expect(filterOptions(o, "ALPHA").map((x) => x.label)).toEqual(["Alpha essay", "alphabet"]);
    expect(filterOptions(o, "")).toHaveLength(3);
  });
});

/** A container from `[instanceId, parentInstanceId, label]` rows in outline order, anchored on `anchor`. */
type Row = [string, string | null, string];
function box(id: string, title: string, rows: Row[], anchor?: string): StructureContainer {
  return {
    containerId: id,
    title,
    anchorInstanceId: anchor,
    entries: rows.map(([instanceId, parent]) => ({ instanceId, parentInstanceId: parent })),
    members: new Map(rows.map(([i, , label]) => [i, { displayLabel: label, tier: 2 }])),
  };
}
const world = (list: StructureContainer[]) => {
  const byId = new Map(list.map((c) => [c.containerId, c]));
  return {
    containers: list.map(({ containerId, title }) => ({ containerId, title })),
    load: (id: string) => byId.get(id),
  };
};
const tree = (list: StructureContainer[], root: string | null, open: ReadonlySet<string> | "all") => {
  const w = world(list);
  return buildStructureNodes(root, w.containers, w.load, open);
};
const shape = (nodes: NavTreeNode[]) => nodes.map((n) => [n.id, n.parentId]);

describe("buildStructureNodes", () => {
  it("puts the root first, closed, and lists nothing under a closed node", () => {
    const out = tree([box("r", "Root", [["a", null, "A"]])], "r", new Set());
    expect(shape(out)).toEqual([["c:r", null]]);
    expect(out[0]).toMatchObject({ label: "Root", containerId: "r", lazy: true });
  });

  it("nests entries to four levels under their engine parent, in the outline's order", () => {
    const rows: Row[] = [
      ["a", null, "A"],
      ["b", "a", "B"],
      ["c", "b", "C"],
      ["d", "c", "D"],
      ["e", "d", "E"],
      ["g", "a", "G"],
      ["f", null, "F"],
    ];
    const out = tree([box("r", "Root", rows)], "r", new Set(["c:r"]));
    expect(shape(out)).toEqual([
      ["c:r", null],
      ["r:a", "c:r"],
      ["r:b", "r:a"],
      ["r:c", "r:b"],
      ["r:d", "r:c"],
      ["r:e", "r:d"],
      ["r:g", "r:a"],
      ["r:f", "c:r"],
    ]);
    const levels = visibleRows(out, new Set(["c:r", "r:a", "r:b", "r:c", "r:d"])).map((r) => r.level);
    expect(levels).toEqual([0, 1, 2, 3, 4, 5, 2, 1]);
  });

  it("gives a record in two containers one row in each, with unique ids", () => {
    const out = tree(
      [
        box("r", "Root", [["x", null, "Shared"], ["y", null, "Other"]]),
        box("c2", "Two", [["x", null, "Shared"], ["m", "x", "M"]], "x"),
        box("c3", "Three", [["y", null, "Other"], ["x", "y", "Shared"]], "y"),
      ],
      "r",
      "all"
    );
    const ids = out.map((n) => n.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(out.filter((n) => n.recordId === "x").map((n) => [n.id, n.inId])).toEqual([["r:x", "r"], ["c3:x", "c3"]]);
  });

  it("shows an anchored entry as one node: its outline children, then its container's entries, never itself", () => {
    const list = [
      box("r", "Root", [["s", null, "Section"], ["k", "s", "Child here"]]),
      box("cs", "Section container", [["s", null, "Section"], ["m", "s", "Inner"], ["n", "m", "Deeper"]], "s"),
    ];
    const closed = tree(list, "r", new Set(["c:r"]));
    expect(shape(closed)).toEqual([["c:r", null], ["r:s", "c:r"], ["r:k", "r:s"]]);
    expect(closed[1]).toMatchObject({ kind: "container", lazy: true, containerId: "cs", recordId: "s", inId: "r" });
    const open = tree(list, "r", new Set(["c:r", "r:s"]));
    expect(shape(open)).toEqual([["c:r", null], ["r:s", "c:r"], ["r:k", "r:s"], ["cs:m", "r:s"], ["cs:n", "cs:m"]]);
    expect(open.some((n) => n.id === "cs:s")).toBe(false);
  });

  it("lists a container once, under the first row of its anchor in tree order", () => {
    const out = tree(
      [
        box("r", "Root", [["a", null, "A"], ["b", null, "B"]]),
        box("ca", "A", [["a", null, "A"], ["p", "a", "P"]], "a"),
        box("cb", "B", [["b", null, "B"], ["p", "b", "P"]], "b"),
        box("c2", "Two", [["p", null, "P"], ["m", "p", "M"]], "p"),
      ],
      "r",
      "all"
    );
    expect(out.filter((n) => n.containerId === "c2").map((n) => n.id)).toEqual(["ca:p"]);
    expect(out.find((n) => n.id === "cb:p")).toMatchObject({ kind: "record", recordId: "p" });
  });

  it("puts containers no anchor reaches in a last, closed group with a count, in the given order", () => {
    const list = [
      box("r", "Root", [["a", null, "A"]]),
      box("z", "Zed", [["z1", null, "Z1"]]),
      box("y", "Why", [["y1", null, "Y1"]]),
    ];
    const closed = tree(list, "r", new Set(["c:r"]));
    expect(closed.filter((n) => n.parentId === null).map((n) => n.id)).toEqual(["c:r", UNREACHED_ID]);
    expect(closed.find((n) => n.id === UNREACHED_ID)).toMatchObject({ label: "Not in the navigation", count: 2 });
    expect(closed.filter((n) => n.parentId === UNREACHED_ID).map((n) => n.label)).toEqual(["Zed", "Why"]);
    expect(closed.some((n) => n.id === "z:z1")).toBe(false);
    const open = tree(list, "r", new Set([UNREACHED_ID, "c:z"]));
    expect(shape(open).filter(([id]) => String(id).startsWith("z:"))).toEqual([["z:z1", "c:z"]]);
  });

  it("opens a section from the root's own entry, not from a deeper row of the same record", () => {
    const out = tree(
      [
        box("r", "Root", [["i", null, "Identity"], ["s", null, "Section"]]),
        box("sum", "Summary", [["i", null, "Identity"], ["s", "i", "Section"]], "i"),
        box("cs", "Section", [["s", null, "Section"], ["m", "s", "Inner"]], "s"),
      ],
      "r",
      "all"
    );
    expect(out.filter((n) => n.containerId === "cs").map((n) => n.id)).toEqual(["r:s"]);
    expect(out.find((n) => n.id === "sum:s")).toMatchObject({ kind: "record" });
  });

  it("keeps the root's other entries when one of them anchors a container", () => {
    const out = tree(
      [
        box("r", "Root", [["i", null, "Identity"], ["s", null, "Section"], ["t", null, "Plain"]]),
        box("cs", "Section", [["s", null, "Section"]], "s"),
      ],
      "r",
      new Set(["c:r"])
    );
    expect(out.filter((n) => n.parentId === "c:r").map((n) => n.label)).toEqual(["Identity", "Section", "Plain"]);
    expect(out.some((n) => n.id === UNREACHED_ID)).toBe(false);
  });
});

describe("locateNode", () => {
  const list = [
    box("r", "Root", [["x", null, "X"], ["y", null, "Y"]]),
    box("c2", "Two", [["x", null, "X"], ["y", "x", "Y"]], "x"),
  ];
  const all = tree(list, "r", "all");
  it("finds the row of an entry in the named container, else the first in tree order", () => {
    expect(locateNode(all, { instanceId: "y", containerId: "c2" })?.id).toBe("c2:y");
    expect(locateNode(all, { instanceId: "y" })?.id).toBe("c2:y");
    expect(locateNode(all, { instanceId: "y", containerId: "nowhere" })?.id).toBe("c2:y");
  });
  it("finds a container row when no instance is named", () => {
    expect(locateNode(all, { containerId: "r" })?.id).toBe("c:r");
    expect(locateNode(all, { containerId: "c2" })?.id).toBe("r:x");
    expect(locateNode(all, { instanceId: "gone" })).toBeUndefined();
  });
});
