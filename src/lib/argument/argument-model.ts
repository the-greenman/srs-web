/**
 * argument-model — the Argument view's map (srs-web#845, a lab view): one container read as a chain of
 * main steps, each with what supports it and what counters it, and each support or counter with its own
 * supports and counters below it. Headless (ADR-027): no markup, no `document`.
 *
 * A container typed `telling` is a walk over the argument (SemanticOps decision 5bb1242d): every top-level
 * entry is a step in the telling's own order, none taken out, and a note is the teller's own words.
 *
 * The steps are the container's top-level entries in the container's own order (its arranged outline,
 * the order the structure guide says to read in), less every entry that another entry rests on: a premise the hypothesis depends on is a support of the hypothesis, not a
 * step of its own. A step that roots a section container drills into that container's own chain.
 *
 * Roles are named here, in ROLES. Relation definitions carry a category but no stance (`evidences` and
 * `challenges` are both "evidence"), so which side a neighbour is on cannot be read from the engine.
 * ponytail: a lab role map over public relation types; give relation types a stance, or move the map to
 * the core, once it holds on a second argument (srs-programme exercise 451a23ba collects the strain).
 */
import { type ContextItem, loadEdges, memberItems } from "$lib/lens/lens-data.js";
import { type SrsRepository, getContainer } from "$lib/srs-client.js";

export type Role = "support" | "counter";
export type Edge = Pick<ContextItem, "id" | "label" | "typeName" | "direction" | "relationType">;

/**
 * relationType → the role the record at the OTHER end plays, by the edge's direction seen from this
 * record: `X evidences this` is in, `this depends-on X` is out.
 */
export const ROLES: Record<string, Partial<Record<Edge["direction"], Role>>> = {
  evidences: { in: "support" },
  "depends-on": { out: "support" },
  "com.mudemocracy.argument/measures": { in: "support" },
  challenges: { in: "counter" },
  "com.mudemocracy.argument/challenges": { in: "counter" },
  "com.mudemocracy.essay/counters": { in: "counter" },
};
/** Arrangement, not argument: never counted as an unshown link (order is the container's). */
const STRUCTURE = new Set(["precedes", "contains"]);
/** How far below a step its supports and counters are followed. */
export const DEPTH = 3;

export const roleOf = (e: Pick<Edge, "relationType" | "direction">): Role | undefined =>
  ROLES[e.relationType]?.[e.direction];

export interface ArgNode {
  id: string;
  label: string;
  typeName?: string;
  /** The relation that brought it in (absent on a step). */
  relationType?: string;
  supports: ArgNode[];
  counters: ArgNode[];
  /** It has supports or counters below the depth followed. */
  more: boolean;
}

export interface Step extends ArgNode {
  /** A note in a telling: the teller's own connecting words, not a claim. */
  prose?: boolean;
  /** The container this step roots: zooming in drills into it. */
  sectionContainerId?: string;
  /** Its other relations to later steps (produces, implements…), labelled by type. */
  links: { to: string; relationType: string }[];
}

export interface ArgumentMap {
  containerId: string;
  /** The container is a telling: steps are its entries as written, not an argument's chain. */
  telling: boolean;
  steps: Step[];
  /** Every member's section container, steps or not, so a support that roots one still drills into it. */
  sections: Record<string, string>;
  /** Relations on the steps this view does not place, by type: the strain on ROLES. */
  unshown: { relationType: string; count: number }[];
}

export interface Member {
  id: string;
  label: string;
  typeName?: string;
  sectionContainerId?: string;
  /** A Tier-0 note (no type). */
  note?: boolean;
}

/** Memoise an edge reader: each record's neighbours are read once per build. */
function memo(edges: (id: string) => Edge[]): (id: string) => Edge[] {
  const seen = new Map<string, Edge[]>();
  return (id) => {
    const hit = seen.get(id);
    if (hit) return hit;
    const e = edges(id);
    seen.set(id, e);
    return e;
  };
}

/** A record with its supports and counters followed `depth` levels down; a cycle stops at its repeat. */
export function treeOf(
  root: Omit<ArgNode, "supports" | "counters" | "more">,
  edges: (id: string) => Edge[],
  depth = DEPTH,
  path: ReadonlySet<string> = new Set()
): ArgNode {
  const here = new Set(path).add(root.id);
  // One entry per neighbour and role: two edges to the same record (evidences and measures) show it once.
  const seen = new Set<string>();
  const roled = edges(root.id).filter((e) => {
    const key = `${roleOf(e)}:${e.id}`;
    if (!roleOf(e) || here.has(e.id) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const kids = (role: Role) =>
    depth > 0
      ? roled
          .filter((e) => roleOf(e) === role)
          .map((e) =>
            treeOf(
              { id: e.id, label: e.label, typeName: e.typeName, relationType: e.relationType },
              edges,
              depth - 1,
              here
            )
          )
      : [];
  return {
    ...root,
    supports: kids("support"),
    counters: kids("counter"),
    more: depth <= 0 && roled.length > 0,
  };
}

/** The map, from the container's members, the engine's order and an edge reader. Pure given `edges`. */
export function buildArgument(
  containerId: string,
  members: Member[],
  order: string[],
  edges: (id: string) => Edge[],
  depth = 1,
  telling = false
): ArgumentMap {
  const read = memo(edges);
  const byId = new Map(members.map((m) => [m.id, m]));
  /** member -> the members it supports or counters (a role edge seen from the member it rests under). */
  const under = new Map<string, Set<string>>();
  for (const m of members)
    for (const e of read(m.id))
      if (e.id !== m.id && byId.has(e.id) && roleOf(e)) {
        if (!under.has(e.id)) under.set(e.id, new Set());
        under.get(e.id)?.add(m.id);
      }
  const ordered = [
    ...order.filter((id) => byId.has(id)),
    ...members.map((m) => m.id).filter((id) => !order.includes(id)),
  ];
  // A member leaves the chain only when it sits under a member that stays a step, and not under one
  // that sits under it in turn: a mutual pair stays, and nothing the chain cannot show is dropped.
  const isStep = new Set(ordered);
  for (let changed = !telling; changed; ) {
    changed = false;
    for (const id of ordered) {
      if (!isStep.has(id)) continue;
      const parents = [...(under.get(id) ?? [])].filter(
        (p) => isStep.has(p) && !under.get(p)?.has(id)
      );
      if (parents.length) {
        isStep.delete(id);
        changed = true;
      }
    }
  }
  const stepIds = ordered.filter((id) => isStep.has(id));
  const unshown = new Map<string, number>();
  const steps = stepIds.map((id): Step => {
    const m = byId.get(id) ?? { id, label: id };
    const links: Step["links"] = [];
    for (const e of read(id)) {
      if (roleOf(e) || STRUCTURE.has(e.relationType)) continue;
      if (isStep.has(e.id)) {
        if (e.direction === "out") links.push({ to: e.id, relationType: e.relationType });
      } else unshown.set(e.relationType, (unshown.get(e.relationType) ?? 0) + 1);
    }
    return {
      ...treeOf({ id, label: m.label, typeName: m.typeName }, read, depth),
      ...(m.sectionContainerId ? { sectionContainerId: m.sectionContainerId } : {}),
      ...(telling && m.note ? { prose: true } : {}),
      links,
    };
  });
  return {
    containerId,
    telling,
    steps,
    sections: Object.fromEntries(
      members.flatMap((m) => (m.sectionContainerId ? [[m.id, m.sectionContainerId]] : []))
    ),
    unshown: [...unshown]
      .map(([relationType, count]) => ({ relationType, count }))
      .sort((a, b) => b.count - a.count),
  };
}

/** The map of a container, read from the engine: its top-level entries in outline order, neighbours. */
export function loadArgument(repo: SrsRepository, containerId: string): ArgumentMap {
  const members: Member[] = memberItems(repo, containerId)
    .filter((i) => i.depth === 0)
    .map((i) => ({
      id: i.id,
      label: i.label,
      typeName: i.typeName,
      sectionContainerId: i.sectionContainerId,
      note: !i.typeId,
    }));
  return buildArgument(
    containerId,
    members,
    members.map((m) => m.id),
    (id) => loadEdges(repo, id),
    1,
    getContainer(repo, containerId).containerType === "telling"
  );
}

/** One step zoomed in: its supports and counters followed DEPTH levels down. */
export function loadStepTree(
  repo: SrsRepository,
  step: Pick<ArgNode, "id" | "label" | "typeName">
): ArgNode {
  return treeOf(
    step,
    memo((id) => loadEdges(repo, id))
  );
}

/**
 * A record's text as paragraphs, for reading: its own line breaks, and a new paragraph where a sentence
 * opens with three or more words in capitals (how the muSrs claims mark their turns).
 * ponytail: a reading aid over one corpus's habit; a record that carries paragraphs makes it unneeded.
 */
export function paragraphs(text: string): string[] {
  return text
    .split(/\n\s*\n|\n/)
    .flatMap((p) => p.split(/(?<=[.!?:;])\s+(?=[A-Z][A-Z'’-]+(?:\s+[A-Z][A-Z'’,-]*){2,})/))
    .map((p) => p.trim())
    .filter(Boolean);
}

/**
 * One stage of a walk through the chain: the overview (`step` -1), then each step, then what is for it,
 * then what is against it. A step with nothing for (or against) it has no stage for that side.
 */
export interface Stage {
  step: number;
  part: "overview" | "step" | Role;
}

export function stagesOf(steps: Pick<ArgNode, "supports" | "counters">[]): Stage[] {
  return [
    { step: -1, part: "overview" },
    ...steps.flatMap((s, step): Stage[] => [
      { step, part: "step" },
      ...(s.supports.length ? [{ step, part: "support" as const }] : []),
      ...(s.counters.length ? [{ step, part: "counter" as const }] : []),
    ]),
  ];
}

/** Whether a part of a step is shown at stage `at`: everything up to and including the current stage. */
export function shownAt(stages: Stage[], at: number, step: number, part: Stage["part"]): boolean {
  const i = stages.findIndex((s) => s.step === step && s.part === part);
  return i !== -1 && i <= at;
}
