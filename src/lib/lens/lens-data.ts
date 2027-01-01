/**
 * lens-data — every engine read the lens panes need, as plain functions over the WASM client so the
 * three components stay presentational (fixture-renderable on /styleguide). No SRS semantics here:
 * labels, order, depth, columns and neighbours all come resolved from the core, and no relation
 * result is computed in TypeScript (ADR-025, D10).
 */
import type { ContextBy } from "$lib/address.js";
import { definitionToComposites, definitionToFields } from "$lib/editor/blueprint-fields.js";
import type { CompositeFormDef } from "$lib/editor/blueprint-fields.js";
import type { FieldFormDef } from "$lib/governance/types.js";
import { humanise } from "$lib/labels.js";
import { neighbourEnd } from "$lib/relation-ends.js";
import {
  type Actor,
  type DiscoveryHit,
  type FieldFacet,
  type NoteInstance,
  type ProjectedRecord,
  type RelationTypeInfo,
  type SchemaDefinition,
  type SrsRecord,
  type SrsRepository,
  containersForInstance,
  documentViewsForContainer,
  find,
  getContainerOutline,
  getNote,
  getRecord,
  listContainers,
  neighbours,
  renderDocumentView,
  resolveContainerView,
  typeSchema,
} from "$lib/srs-client.js";
import { splitByBoundary } from "./lens-distinctions.js";
import { type ContextGroupDef, type Lens, defaultContext } from "./lens.js";

export const PAGE = 100;
export const NEIGHBOUR_PAGE = 20;

export interface Item {
  id: string;
  label: string;
  typeName?: string;
  typeId?: string;
  lifecycle?: string;
  createdBy?: Actor;
  depth: number;
  /** A nested anchored container this entry roots; expandable one level. */
  sectionContainerId?: string;
  /** Outline entries only: the core's parentInstanceId (null at the top) and whether entries nest under it. */
  parentId?: string | null;
  hasChildren?: boolean;
  /** Group heading (a section title, container title or distinction value). */
  group?: string;
  record?: SrsRecord;
}

/**
 * A board column: a ColumnSpec column (carries fieldId; its cells are read by the core-provided
 * `fieldName`, as the governance list pane reads them), or one of the fixed label/type/state columns.
 */
export type Column =
  | { kind: "field"; fieldId: string; fieldName: string; label: string }
  | { kind: "label" | "type" | "state" };

export interface CollectionData {
  items: Item[];
  columns: Column[];
  total: number;
}

export interface ContextItem {
  id: string;
  label: string;
  typeName?: string;
  direction: "in" | "out";
  relationType: string;
  /** The other end is in another repository: shown as text, never opened, added or counted. */
  foreign?: true;
}

export interface ContextGroupData {
  def: ContextGroupDef;
  total: number;
  items: ContextItem[];
}

export interface Shown {
  compositionId: string;
  containerId: string;
  label: string;
}

/** One record ready to read as prose (or edit): the record and its schema fields; no record = a note. */
export interface ReadData {
  id: string;
  label: string;
  record?: SrsRecord;
  /** A Tier 0 note, read through getNote when the id is not a record. */
  note?: NoteInstance;
  fields: FieldFormDef[];
  composites: CompositeFormDef[];
}

export type FocusData =
  | { kind: "read"; block: ReadData }
  /**
   * Document composed from records, one read block each (selectable, editable): `head` is the record
   * that anchors the container, shown as the document's heading (else `title`).
   */
  | { kind: "blocks"; title: string; head?: ReadData; blocks: ReadData[] }
  /** Document rendered from a composition (markdown through the core renderMarkdown), read-only. */
  | { kind: "document"; markdown: string; containerId: string }
  | { kind: "none" };

/** A type name in user words, through the one shared humaniser. */
const typeLabel = (name?: string) => (name ? humanise(name) : undefined);
/** ponytail: ADR-025 gap 5 (srs#928) — a Composition has no display title; humanise its name. */
const compositionTitle = (v: { name: string }) => humanise(v.name);
/** Sets with no container view: label, type and state only. */
// ponytail: ADR-025 gap 6 (srs#931) — schema-order field columns wait for engine field ids.
const FIXED_COLUMNS: Column[] = [{ kind: "label" }, { kind: "type" }, { kind: "state" }];

/** A container's body entries in arranged order, each joined with its resolved member (label, record). */
export function memberItems(repo: SrsRepository, containerId: string, group?: string): Item[] {
  const view = resolveContainerView(repo, containerId);
  const byId = new Map(view.members.map((m) => [m.instanceId, m]));
  return getContainerOutline(repo, containerId).body.map((e) => {
    const m = byId.get(e.instanceId);
    return {
      id: e.instanceId,
      label: m?.displayLabel || e.instanceId.slice(0, 8),
      typeName: typeLabel(m?.record?.typeName),
      typeId: m?.record?.typeId,
      lifecycle: m?.record?.lifecycle,
      createdBy: m?.record?.createdBy,
      depth: e.depth,
      sectionContainerId: m?.sectionContainerId,
      parentId: e.parentInstanceId ?? null,
      hasChildren: e.hasChildren,
      group,
      record: m?.record,
    };
  });
}

function recordItem(r: SrsRecord, group?: string): Item {
  return {
    id: r.instanceId,
    label: r.displayLabel || r.instanceId.slice(0, 8),
    typeName: typeLabel(r.typeName),
    typeId: r.typeId,
    lifecycle: r.lifecycle,
    createdBy: r.createdBy,
    depth: 0,
    group,
    record: r,
  };
}

/** A find hit as an item: the record when it reads, else the hit's own label and type. */
function hitItem(repo: SrsRepository, h: DiscoveryHit): Item {
  // ponytail: ADR-025 gap 4 (srs-rust#1380) — find hits carry no field values, so one getRecord per hit.
  const r = tryRecord(repo, h.instanceId);
  return r
    ? recordItem(r)
    : {
        id: h.instanceId,
        label: h.label,
        typeName: typeLabel(h.typeName),
        typeId: h.typeId,
        lifecycle: h.lifecycleState,
        depth: 0,
      };
}

/**
 * Where each Item's `record` comes from: outline → resolveContainerView members' `record`;
 * type → find({ typeId }, { limit: offset + PAGE }) then getRecord per hit (gap 4);
 * find → find({}, { limit: offset + PAGE }) then getRecord per hit (gap 4);
 * composition → the JSON render projection's ids then getRecord (gap 1); ids → getRecord.
 * columns: resolveContainerView(...).columns for outline lenses (an empty ColumnSpec falls back);
 * [label, type, state] for every other kind (gap 6).
 */
export function loadCollection(repo: SrsRepository, lens: Lens, offset = 0): CollectionData {
  const c = lens.collection;
  switch (c.kind) {
    case "outline": {
      const items = memberItems(repo, c.containerId);
      const columns: Column[] = [...resolveContainerView(repo, c.containerId).columns]
        .sort((a, b) => a.order - b.order)
        .slice(0, 4)
        .map((col) => ({
          kind: "field",
          fieldId: col.fieldId,
          fieldName: col.fieldName,
          label: col.displayLabel,
        }));
      // A container view with an empty ColumnSpec falls back to label, type and state.
      return { items, columns: columns.length > 0 ? columns : FIXED_COLUMNS, total: items.length };
    }
    case "composition": {
      // ponytail: ADR-025 gap 1 (srs-rust#1378) — no binding reads one Composition by id with its
      // sections, so the JSON projection stands in: its sections name the records.
      const projection = renderDocumentView(repo, c.compositionId, "json").projection;
      const flatten = (rs: ProjectedRecord[]): ProjectedRecord[] =>
        rs.flatMap((r) => [r, ...flatten(r.children ?? [])]);
      const items = (projection?.sections ?? []).flatMap((s) =>
        flatten(s.records).map((pr) => {
          const r = tryRecord(repo, pr.instanceId);
          return r
            ? recordItem(r, s.title ?? "")
            : {
                id: pr.instanceId,
                label: pr.recordHeading ?? pr.instanceId.slice(0, 8),
                depth: 0,
                group: s.title ?? "",
              };
        })
      );
      return { items, columns: FIXED_COLUMNS, total: items.length };
    }
    case "type": {
      const r = find(repo, { typeId: c.typeId }, { limit: offset + PAGE, offset: 0 });
      const items = r.hits.map((h) => hitItem(repo, h));
      return { items, columns: schemaColumns(repo, items), total: r.total };
    }
    case "find": {
      const r = find(repo, {}, { limit: offset + PAGE, offset: 0 });
      return { items: r.hits.map((h) => hitItem(repo, h)), columns: FIXED_COLUMNS, total: r.total };
    }
    case "ids": {
      const items = c.ids.map((id) => {
        const r = tryRecord(repo, id);
        return r ? recordItem(r) : { id, label: id.slice(0, 8), depth: 0 };
      });
      return { items, columns: FIXED_COLUMNS, total: items.length };
    }
  }
}

/** A record, or undefined for a Tier 0 note (getRecord throws on one). */
export function tryRecord(repo: SrsRepository, id: string): SrsRecord | undefined {
  try {
    return getRecord(repo, id) ?? undefined;
  } catch {
    return undefined;
  }
}

/** An id the engine can place: a record, or an instance some container holds (a Tier 0 note). */
export function resolves(repo: SrsRepository, id: string): boolean {
  if (tryRecord(repo, id)) return true;
  try {
    return containersForInstance(repo, id).length > 0;
  } catch {
    return false;
  }
}

/** How many links a record has (the hub guard's count): the engine's total, one item read. */
export function linkCount(repo: SrsRepository, id: string): number {
  return neighbours(repo, id, { limit: 1 }).total;
}

/** One level of a nested anchored container, placed under `parent`. */
export function expandItem(repo: SrsRepository, parent: Item): Item[] {
  if (!parent.sectionContainerId) return [];
  return memberItems(repo, parent.sectionContainerId, parent.group).map((i) => ({
    ...i,
    depth: i.depth + parent.depth + 1,
  }));
}

/** Scalar JSON types short enough for a board cell. */
const SHORT_TYPES = new Set(["string", "number", "integer", "boolean"]);
/** How many schema fields a board shows beside the label (the owner's board-columns ruling, ADR-025). */
const SCHEMA_COLUMNS = 4;

/**
 * Board columns for a set of one Type: label, then the type schema's first four short fields in schema
 * order (`x-srs-order`), each addressed by its Field id (`x-srs-field-id`) and read under the property key
 * the schema itself names. No column is chosen by field name. A set with no record to read a schema from,
 * or a schema with no short field, keeps label, type and state.
 */
function schemaColumns(repo: SrsRepository, items: Item[]): Column[] {
  const first = items.find((i) => i.record)?.record;
  const def = first ? schemaOf(repo, first) : null;
  if (!def) return FIXED_COLUMNS;
  const fields: Column[] = Object.entries(def.properties)
    .filter(
      ([, p]) =>
        p["x-srs-field-id"] &&
        typeof p.type === "string" &&
        SHORT_TYPES.has(p.type) &&
        p.contentMediaType === undefined
    )
    .sort(([, a], [, b]) => (a["x-srs-order"] ?? 0) - (b["x-srs-order"] ?? 0))
    .slice(0, SCHEMA_COLUMNS)
    .map(([key, p]) => ({
      kind: "field" as const,
      fieldId: p["x-srs-field-id"] as string,
      fieldName: key,
      label: p.title ?? humanise(key),
    }));
  return fields.length > 0 ? [{ kind: "label" }, ...fields, { kind: "state" }] : FIXED_COLUMNS;
}

/**
 * The value `item` holds for the Field `fieldId`: the record's Type schema names the key that Field is
 * stored under, so identity is by id and a same-named Field of another Type is never matched.
 */
export function fieldValueById(
  repo: SrsRepository,
  item: Item,
  fieldId: string
): string | undefined {
  const r = item.record;
  const def = r ? schemaOf(repo, r) : null;
  if (!r || !def) return undefined;
  const key = Object.entries(def.properties).find(([, p]) => p["x-srs-field-id"] === fieldId)?.[0];
  const v = key === undefined ? undefined : r.fieldValues?.[key];
  return typeof v === "string" && v !== "" ? v : undefined;
}

/**
 * The Field facets the engine counts over the whole set (not the loaded page), for the collections
 * `find` can scope: one Type, or everything. Other collections offer no Field option.
 */
export function loadFieldFacets(repo: SrsRepository, lens: Lens): FieldFacet[] {
  const c = lens.collection;
  if (c.kind !== "type" && c.kind !== "find") return [];
  try {
    return find(repo, c.kind === "type" ? { typeId: c.typeId } : {}, { limit: 1, facets: true })
      .facets.fields;
  } catch {
    return [];
  }
}

const schemaCache = new WeakMap<SrsRepository, Map<string, SchemaDefinition | null>>();
function schemaOf(repo: SrsRepository, r: SrsRecord): SchemaDefinition | null {
  const m = schemaCache.get(repo) ?? new Map<string, SchemaDefinition | null>();
  schemaCache.set(repo, m);
  const key = `${r.typeId}@${r.typeVersion}`;
  if (!m.has(key)) {
    try {
      m.set(key, typeSchema(repo, r.typeId, r.typeVersion).schema as unknown as SchemaDefinition);
    } catch {
      m.set(key, null);
    }
  }
  return m.get(key) ?? null;
}

export function loadRead(
  repo: SrsRepository,
  id: string,
  label = "",
  record = tryRecord(repo, id)
): ReadData {
  if (!record) {
    const note = getNote(repo, id) ?? undefined;
    return { id, label: note?.title || label || id.slice(0, 8), note, fields: [], composites: [] };
  }
  const def = schemaOf(repo, record);
  return {
    id,
    label: record.displayLabel || label || id.slice(0, 8),
    record,
    fields: def ? definitionToFields(def) : [],
    composites: def ? definitionToComposites(def) : [],
  };
}

/** The Collection as one document: every listed record as a read block, in collection order. */
export function loadBlocks(repo: SrsRepository, items: Item[]): ReadData[] {
  return items.map((i) => loadRead(repo, i.id, i.label, i.record ?? tryRecord(repo, i.id)));
}

/**
 * The container's anchor as `head`, then its body entries in arranged order (getContainerOutline's body
 * excludes the anchor and identity).
 * ponytail: ADR-025 gap 2 (srs-rust#1288) — the rendered composition has no per-record anchors, so
 * Document builds its own blocks; presentation limit: one level deep, every block through RecordProse.
 */
export function loadContainerBlocks(
  repo: SrsRepository,
  containerId: string
): { head?: ReadData; blocks: ReadData[] } {
  const anchor = getContainerOutline(repo, containerId).anchorInstanceId;
  return {
    head: anchor ? loadRead(repo, anchor) : undefined,
    blocks: loadBlocks(repo, memberItems(repo, containerId)),
  };
}

/** The containers a record anchors, then the ones it is a member of, then a caller hint. */
export function containersOf(repo: SrsRepository, id: string, hint?: string): string[] {
  const ids = [
    ...listContainers(repo, { anchorInstanceId: id }).map((c) => c.containerId),
    ...containersForInstance(repo, id).map((c) => c.containerId),
  ];
  if (hint) ids.unshift(hint);
  return [...new Set(ids)];
}

/**
 * documentViewsForContainer over the given containers; nothing else (D10). A composition with a fixed
 * container section is missing until ADR-025 gap 1 (srs-rust#1378).
 */
export function shownIn(repo: SrsRepository, containerIds: string[]): Shown[] {
  return containerIds.flatMap((containerId) =>
    documentViewsForContainer(repo, containerId).map((v) => ({
      compositionId: v.id,
      containerId,
      label: compositionTitle(v),
    }))
  );
}

/**
 * Renders `compositionId`, else the first shownIn composition of the record's containers, as markdown;
 * else a read block. Markdown, not html: the html renderer leaves inline markdown in field values literal.
 * ponytail: ADR-025 gap 2 (srs-rust#1288) — the rendered document carries no instance ids per block,
 * so it cannot highlight or scroll to the selection.
 */
export function loadDocument(
  repo: SrsRepository,
  id: string,
  compositionId?: string,
  hint?: string
): FocusData {
  for (const containerId of containersOf(repo, id, hint)) {
    const pick = compositionId ?? shownIn(repo, [containerId])[0]?.compositionId;
    if (!pick) continue;
    try {
      const r = renderDocumentView(repo, pick, "markdown", containerId);
      if (r.rendered.trim()) return { kind: "document", markdown: r.rendered, containerId };
    } catch {
      // Try the next container; a record with no renderable container falls back to reading.
    }
  }
  return { kind: "read", block: loadRead(repo, id) };
}

/**
 * Every edge of the record: one neighbours(repo, id) call with no limit. A record in another repository
 * may have the id of one here, so its edge carries an id no local record has, and `foreign`.
 */
export function loadEdges(repo: SrsRepository, id: string): ContextItem[] {
  return neighbours(repo, id).neighbours.map((n) => ({
    ...neighbourEnd(n.neighbour),
    typeName: typeLabel(n.neighbour.typeName),
    direction: n.direction,
    relationType: n.relationType,
  }));
}

/**
 * The records one hop from `from` that are not already in `have`, once each. A record in another
 * repository cannot be read, counted or put in a set here, so it is left out.
 */
export function oneHop(
  from: string[],
  have: ReadonlySet<string>,
  edgesOf: (id: string) => ContextItem[]
): { id: string; label: string }[] {
  const found = new Map<string, { id: string; label: string }>();
  for (const id of from)
    for (const e of edgesOf(id))
      if (!e.foreign && !have.has(e.id) && !found.has(e.id))
        found.set(e.id, { id: e.id, label: e.label });
  return [...found.values()];
}

const sameDef = (e: ContextItem, d: ContextGroupDef) =>
  e.relationType === d.relationType && e.direction === d.direction;

/** Buckets `edges` by the defs (same relationType and direction); `total` = bucket size. No engine call. */
export function groupEdges(edges: ContextItem[], defs: ContextGroupDef[]): ContextGroupData[] {
  return defs.map((def) => {
    const items = edges.filter((e) => sameDef(e, def));
    return { def, total: items.length, items };
  });
}

/**
 * The Context groups under a distinction: by link type (defaultContext's defs), one flat "Links" group
 * (none), or inside vs leaving the shown set (boundary, splitByBoundary). No engine call.
 */
export function contextGroups(
  edges: ContextItem[],
  by: ContextBy,
  inSet: ReadonlySet<string>,
  types: RelationTypeInfo[]
): ContextGroupData[] {
  const flat = (label: string, items: ContextItem[]): ContextGroupData => ({
    def: { label, relationType: "", direction: "out" },
    total: items.length,
    items,
  });
  if (by === "none") return [flat("Links", edges)];
  if (by === "boundary") {
    const { inside, outside } = splitByBoundary(edges, inSet);
    return [flat("Inside this set", inside), flat("Leaving this set", outside)];
  }
  return groupEdges(edges, defaultContext(edges, types));
}

/** A graph edge: the node keeps the neighbour's own name (`label`); the edge carries its group label. */
export type GraphEdge = ContextItem & { edgeLabel: string; leaves: boolean };

/**
 * Edges for the graph, named as Context names them: each edge carries the label of the Context group
 * that holds it (one naming source for list and graph), and `leaves` when its other end is outside the
 * shown set (splitByBoundary). Groups with no edges fall back to every edge of the record, so the graph
 * is never blank for a record with links.
 */
export function graphEdges(
  groups: ContextGroupData[],
  all: ContextItem[],
  inSet: ReadonlySet<string>
): GraphEdge[] {
  const named = groups.flatMap((g) => g.items.map((e) => ({ ...e, edgeLabel: g.def.label })));
  const edges =
    named.length > 0 ? named : all.map((e) => ({ ...e, edgeLabel: humanise(e.relationType) }));
  const leaving = new Set(splitByBoundary(edges, inSet).outside);
  return edges.map((e) => ({ ...e, leaves: leaving.has(e) }));
}
