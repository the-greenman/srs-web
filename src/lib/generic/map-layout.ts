/** Pure layout for the relation map: a radial focus view and a capped container view. No SRS semantics. */

export const MAP_W = 720;
export const MAP_H = 440;
const CX = MAP_W / 2;
const CY = MAP_H / 2;

export interface MapNeighbour {
  id: string;
  label: string;
  /** The relation key the engine returned; never rewritten. */
  relationType: string;
  direction: "in" | "out";
  /** The neighbour is in another repository: drawn, but nothing to open. */
  foreign?: boolean;
  /** Optional display name for the edge (Lenses: the Context group label); defaults to `relationType`. */
  edgeLabel?: string;
  /** Optional presentation tone for the edge (Lenses: inside vs leaving the shown set). */
  tone?: "inside" | "leaving";
}

/** The name an edge shows: its display label, else its relation key. */
export const edgeName = (n: Pick<MapNeighbour, "relationType" | "edgeLabel">): string =>
  n.edgeLabel ?? n.relationType;

export interface PlacedNeighbour extends MapNeighbour {
  x: number;
  y: number;
}

export interface FocusLayout {
  center: { x: number; y: number };
  placed: PlacedNeighbour[];
  /** Edge names (edgeName) in first-seen order, with how many placed edges each has, per direction. */
  legend: { name: string; direction: "in" | "out"; count: number }[];
}

/**
 * Inbound neighbours on the left half of an ellipse, outbound on the right, each group ordered by relation
 * type so edges of one type sit together. Nodes are spaced evenly in y, so two-line labels never collide.
 * With one direction only, the focus moves toward the empty side's edge so the graph is not half blank.
 */
export function focusLayout(neighbours: MapNeighbour[]): FocusLayout {
  const hasIn = neighbours.some((n) => n.direction === "in");
  const hasOut = neighbours.some((n) => n.direction === "out");
  const cx = hasIn && hasOut ? CX : hasOut ? 190 : MAP_W - 190;
  const place = (list: MapNeighbour[], side: 1 | -1): PlacedNeighbour[] => {
    const sorted = [...list].sort((a, b) => edgeName(a).localeCompare(edgeName(b)));
    return sorted.map((n, i) => {
      const t = sorted.length === 1 ? 0 : (i / (sorted.length - 1) - 0.5) * 1.9;
      return { ...n, x: cx + side * Math.sqrt(1 - t * t) * 230, y: CY + t * 190 };
    });
  };
  const placed = [
    ...place(
      neighbours.filter((n) => n.direction === "in"),
      -1
    ),
    ...place(
      neighbours.filter((n) => n.direction === "out"),
      1
    ),
  ];
  const legend: FocusLayout["legend"] = [];
  for (const n of placed) {
    const name = edgeName(n);
    const row = legend.find((l) => l.name === name && l.direction === n.direction);
    if (row) row.count++;
    else legend.push({ name, direction: n.direction, count: 1 });
  }
  return { center: { x: cx, y: CY }, placed, legend };
}

export interface ContainerEdge {
  relationId: string;
  relationType: string;
  source: string;
  target: string;
}

export interface ContainerGraph {
  nodes: { id: string; label: string; x: number; y: number }[];
  edges: ContainerEdge[];
  /** Distinct endpoints before the cap. */
  totalNodes: number;
}

export const CONTAINER_NODE_CAP = 24;

/**
 * A container's records on a ring: the first `cap` members in the container's own outline order, and only
 * the edges between them. `totalNodes` is the member count before the cap.
 */
export function containerGraph(
  members: { id: string; label: string }[],
  edges: ContainerEdge[],
  cap = CONTAINER_NODE_CAP
): ContainerGraph {
  const kept = members.slice(0, cap);
  const ids = new Set(kept.map((m) => m.id));
  const nodes = kept.map((m, i) => {
    const angle = (Math.PI * 2 * i) / kept.length - Math.PI / 2;
    return { ...m, x: CX + Math.cos(angle) * 270, y: CY + Math.sin(angle) * 170 };
  });
  return {
    nodes,
    edges: edges.filter((e) => ids.has(e.source) && ids.has(e.target)),
    totalNodes: members.length,
  };
}
