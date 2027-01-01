/**
 * nav-tree — the headless model behind NavTree (story muDemocracy.org#282, phase 6).
 *
 * A flat, ordered list of nodes with `parentId` links in; the rows to show out. No markup, no DOM
 * beyond an optional Storage handle (ADR-027 headless layer). The hierarchy itself is the engine's
 * (`repositoryNavigation`, `getContainerOutline`): this module only decides what is visible, where
 * focus goes on a key press, and what to remember.
 */

export interface NavTreeNode {
  /** Stable id, unique in the tree. */
  id: string;
  label: string;
  /** Parent node id; null for a root. A parent must precede its children in the list. */
  parentId: string | null;
  /** Small trailing text (a type, a "note" mark). */
  detail?: string;
  /** Optional trailing count (e.g. open annotations, Phase 3). */
  count?: number;
  /** Expandable although no child is loaded yet (children are fetched on expand). */
  lazy?: boolean;
  /** A kind of its own (a record rather than a container); styling and test hook only. */
  kind?: string;
  /** An entry row: the instance it opens. Also set on an entry that anchors a container. */
  recordId?: string;
  /** An entry row: the container it is listed in (the address's `in`). */
  inId?: string;
  /** A container row: the container it opens (an entry that anchors one, the root, a group member). */
  containerId?: string;
}

export interface NavRow {
  node: NavTreeNode;
  /** 0 for a root. */
  level: number;
  expandable: boolean;
  expanded: boolean;
}

function childIndex(nodes: readonly NavTreeNode[]): Map<string | null, NavTreeNode[]> {
  const byParent = new Map<string | null, NavTreeNode[]>();
  for (const node of nodes) {
    const list = byParent.get(node.parentId) ?? [];
    list.push(node);
    byParent.set(node.parentId, list);
  }
  return byParent;
}

/** Ids of every ancestor of `id`, nearest first. Stops at a missing parent or a cycle. */
export function ancestorsOf(nodes: readonly NavTreeNode[], id: string): string[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out: string[] = [];
  const seen = new Set<string>([id]);
  let cursor = byId.get(id)?.parentId ?? null;
  while (cursor !== null && byId.has(cursor) && !seen.has(cursor)) {
    out.push(cursor);
    seen.add(cursor);
    cursor = byId.get(cursor)?.parentId ?? null;
  }
  return out;
}

/**
 * The rows to render, in order. With a non-blank `filter`, a node shows if its label contains the text
 * (case-insensitive) or a descendant does; ancestors of a match are expanded regardless of `expanded`.
 */
export function visibleRows(
  nodes: readonly NavTreeNode[],
  expanded: ReadonlySet<string>,
  filter = ""
): NavRow[] {
  const byParent = childIndex(nodes);
  const needle = filter.trim().toLowerCase();
  const keep = new Set<string>();
  if (needle) {
    for (const node of nodes) {
      if (node.label.toLowerCase().includes(needle)) {
        keep.add(node.id);
        for (const a of ancestorsOf(nodes, node.id)) keep.add(a);
      }
    }
  }
  const rows: NavRow[] = [];
  const walk = (parentId: string | null, level: number): void => {
    for (const node of byParent.get(parentId) ?? []) {
      if (needle && !keep.has(node.id)) continue;
      const children = byParent.get(node.id) ?? [];
      const expandable = children.length > 0 || node.lazy === true;
      const isOpen =
        expandable && (needle ? children.some((c) => keep.has(c.id)) : expanded.has(node.id));
      rows.push({ node, level, expandable, expanded: isOpen });
      if (isOpen) walk(node.id, level + 1);
    }
  };
  walk(null, 0);
  return rows;
}

export type NavKey = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight" | "Home" | "End";

export interface NavKeyResult {
  /** Row id that should take focus. */
  focus?: string;
  /** Open or close the focused row. */
  toggle?: { id: string; open: boolean };
}

/** WAI-ARIA tree keyboard model over the visible rows. */
export function keyNavigate(
  rows: readonly NavRow[],
  currentId: string | null,
  key: NavKey
): NavKeyResult {
  if (rows.length === 0) return {};
  const index = Math.max(
    0,
    rows.findIndex((r) => r.node.id === currentId)
  );
  const row = rows[index];
  switch (key) {
    case "ArrowDown":
      return { focus: rows[Math.min(index + 1, rows.length - 1)].node.id };
    case "ArrowUp":
      return { focus: rows[Math.max(index - 1, 0)].node.id };
    case "Home":
      return { focus: rows[0].node.id };
    case "End":
      return { focus: rows[rows.length - 1].node.id };
    case "ArrowRight":
      if (row.expandable && !row.expanded) return { toggle: { id: row.node.id, open: true } };
      if (row.expanded && rows[index + 1]?.level === row.level + 1)
        return { focus: rows[index + 1].node.id };
      return {};
    case "ArrowLeft": {
      if (row.expanded) return { toggle: { id: row.node.id, open: false } };
      for (let i = index - 1; i >= 0; i--) {
        if (rows[i].level < row.level) return { focus: rows[i].node.id };
      }
      return {};
    }
  }
}

/** Read a remembered expanded set. Any failure (no storage, bad JSON) yields an empty set. */
export function loadExpanded(
  key: string,
  storage: Pick<Storage, "getItem"> | undefined
): Set<string> {
  try {
    const raw = storage?.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(
      Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : []
    );
  } catch {
    return new Set();
  }
}

export function saveExpanded(
  key: string,
  expanded: ReadonlySet<string>,
  storage: Pick<Storage, "setItem"> | undefined
): void {
  try {
    storage?.setItem(key, JSON.stringify([...expanded].sort()));
  } catch {
    // Remembering is a convenience; a full or blocked store must not break navigation.
  }
}

/**
 * Filter a searchable list (the top-bar picker): label contains the text, case-insensitive, order kept.
 * A blank query returns everything.
 */
export function filterOptions<T extends { label: string }>(
  options: readonly T[],
  query: string
): T[] {
  const needle = query.trim().toLowerCase();
  return needle ? options.filter((o) => o.label.toLowerCase().includes(needle)) : [...options];
}

/** One container as the Structure tree needs it: the engine's outline, and the members' labels. */
export interface StructureContainer {
  containerId: string;
  title: string;
  containerType?: string | null;
  /** The entry that anchors this container (the engine's `anchorInstanceId`): that entry opens it. */
  anchorInstanceId?: string | null;
  /** The engine's container outline, in document order (`getContainerOutline(...).entries`). */
  entries: { instanceId: string; parentInstanceId?: string | null }[];
  /** Labels and tier (`resolveContainerView(...).members`); read only for rows that are shown, so it may load late. */
  members: ReadonlyMap<string, { displayLabel?: string | null; tier?: number }>;
}

export const UNREACHED_ID = "unreached";
export const UNREACHED_LABEL = "Not in the navigation";

/**
 * The Structure tree as flat nodes. Top is the root container; under a container sit its outline
 * entries, each under its engine parent at any depth. An entry that anchors a container is one node: its
 * outline children come first, then (once opened) that container's own entries, never the anchor again.
 * A container is listed under the first anchor that reaches it; node ids are `container:instance`, so a
 * record in several containers has one row in each. Containers no anchor reaches from the root go in a
 * closed last group, in the order given. `expanded` is the open node ids, or "all" (to locate a row).
 */
export function buildStructureNodes(
  rootId: string | null,
  containers: readonly { containerId: string; title: string; containerType?: string | null }[],
  load: (containerId: string) => StructureContainer | undefined,
  expanded: ReadonlySet<string> | "all"
): NavTreeNode[] {
  const out: NavTreeNode[] = [];
  const open = (id: string) => expanded === "all" || expanded.has(id);
  const known = new Map(containers.map((c) => [c.containerId, c]));
  // A plain container says nothing about itself: the title needs the room.
  const typeOf = (id: string) => known.get(id)?.containerType ?? undefined;
  /** Which row opens each container: its anchor's first row, the root's own entries before any other. */
  const claimed = new Map<string, string>();
  const anchoring = new Map<string, string[]>();
  for (const c of containers) {
    const a = load(c.containerId)?.anchorInstanceId;
    if (a) anchoring.set(a, [...(anchoring.get(a) ?? []), c.containerId]);
  }

  // `build` is false while walking only to learn which containers an anchor reaches.
  const list = (
    container: StructureContainer,
    parentNodeId: string,
    anchorId: string | null,
    build: boolean,
    follow: boolean
  ): void => {
    const ids = new Set(container.entries.map((e) => e.instanceId));
    const kids = new Map<string | null, StructureContainer["entries"]>();
    for (const e of container.entries) {
      if (e.instanceId === anchorId) continue;
      const p =
        e.parentInstanceId && e.parentInstanceId !== anchorId && ids.has(e.parentInstanceId)
          ? e.parentInstanceId
          : null;
      kids.set(p, [...(kids.get(p) ?? []), e]);
    }
    const emit = (key: string | null, parent: string, visible: boolean): void => {
      for (const e of kids.get(key) ?? []) {
        const id = `${container.containerId}:${e.instanceId}`;
        const sc = follow
          ? anchoring
              .get(e.instanceId)
              ?.find((c) => c !== container.containerId && (claimed.get(c) ?? id) === id)
          : undefined;
        const anchors = !!sc;
        if (sc) claimed.set(sc, id);
        if (visible) {
          const m = container.members.get(e.instanceId);
          out.push({
            id,
            label: m?.displayLabel || e.instanceId.slice(0, 8),
            parentId: parent,
            detail: anchors ? typeOf(sc as string) : m?.tier === 0 ? "note" : undefined,
            kind: anchors ? "container" : m?.tier === 0 ? "note" : "record",
            lazy: anchors || undefined,
            recordId: e.instanceId,
            inId: container.containerId,
            containerId: sc,
          });
        }
        const shown = visible && open(id);
        emit(e.instanceId, id, visible);
        if (anchors) {
          const inner = load(sc as string);
          if (inner) list(inner, id, e.instanceId, shown, true);
        }
      }
    };
    emit(null, parentNodeId, build);
  };

  const root = rootId ? load(rootId) : undefined;
  if (rootId && root) {
    claimed.set(rootId, `c:${rootId}`);
    for (const e of root.entries) {
      const first = anchoring.get(e.instanceId)?.find((c) => !claimed.has(c));
      if (first) claimed.set(first, `${rootId}:${e.instanceId}`);
    }
    const id = `c:${rootId}`;
    out.push({
      id,
      label: root.title,
      parentId: null,
      detail: typeOf(rootId),
      lazy: true,
      kind: "container",
      containerId: rootId,
    });
    list(root, id, null, open(id), true);
  }
  const rest = containers.filter((c) => !claimed.has(c.containerId));
  if (rest.length > 0) {
    out.push({
      id: UNREACHED_ID,
      label: UNREACHED_LABEL,
      parentId: null,
      lazy: true,
      kind: "group",
      count: rest.length,
    });
    for (const c of rest) {
      const id = `c:${c.containerId}`;
      out.push({
        id,
        label: c.title,
        parentId: UNREACHED_ID,
        detail: typeOf(c.containerId),
        lazy: true,
        kind: "container",
        containerId: c.containerId,
      });
    }
    for (const c of rest) {
      const data = load(c.containerId);
      if (data && open(UNREACHED_ID) && open(`c:${c.containerId}`))
        list(data, `c:${c.containerId}`, null, true, false);
    }
  }
  return out;
}

/**
 * The row for an address: the entry `instanceId` listed in `containerId` (any container when that has no
 * such row), else the first row for the instance in tree order; with no instance, the row that opens
 * `containerId`. `nodes` should be built with everything open so a closed branch can be found.
 */
export function locateNode(
  nodes: readonly NavTreeNode[],
  at: { instanceId?: string; containerId?: string }
): NavTreeNode | undefined {
  const { instanceId, containerId } = at;
  if (instanceId) {
    const mine = nodes.filter((n) => n.recordId === instanceId);
    return mine.find((n) => n.inId === containerId) ?? mine[0];
  }
  if (!containerId) return undefined;
  return (
    nodes.find((n) => n.containerId === containerId && !n.recordId) ??
    nodes.find((n) => n.containerId === containerId)
  );
}
