/**
 * Document kinds (ADR-033, srs-web#847): a package declares an outline document the way a website
 * declares its blocks (ADR-029). A Composition tagged `document` is a kind: `rootTypeRefs[0]` is the
 * anchor type and each section's `typeDispatch` maps a member type to the View that draws it. The
 * View's field views give order, `visible`, and `displayHint` (`brief`: editor-only). The agent policy
 * is the Composition's tags: `agents-write`, and `fill-only:<field name>` (an agent may set that field
 * only while it is empty). It is not a field hint: `displayHint` is one presentation value per field.
 * Generic: no package, type or field is named here.
 */
import {
  type AgentWriteGuard,
  type DocumentView,
  type SrsRepository,
  getComposition,
  getTypeIdentityField,
  getView,
  listDocumentViews,
  listFields,
  listTypes,
} from "$lib/srs-client.js";

export interface FieldSlot {
  fieldId: string;
  name: string;
  order: number;
  visible: boolean;
  hint?: string;
  /** The View's label for the field, when it gives one. */
  label?: string;
  /** The field's `fieldType.datatype` (string, integer, ...), so an editor writes the right JSON type. */
  datatype?: string;
}

export interface BlockView {
  viewId: string;
  viewName: string;
  types: string[];
  fields: FieldSlot[];
}

/** Type key (`namespace/name`) to the View that draws it, read from every section's `typeDispatch`. */
export function readDispatch(repo: SrsRepository, c: DocumentView): Map<string, BlockView> {
  const fields = new Map(listFields(repo).map((f) => [f.id, f]));
  const views = new Map<string, BlockView>();
  const dispatch = new Map<string, BlockView>();
  for (const section of c.sections) {
    // The engine returns typeDispatch's keys sorted; the section's typeFilter keeps the author's order.
    const map: Record<string, string> = section.typeDispatch ?? {};
    const filter = section.source?.typeFilter;
    const ordered = Array.isArray(filter) ? filter.map(String) : [];
    const keys = [...new Set([...ordered, ...Object.keys(map)])];
    for (const [typeKey, viewId] of keys.filter((k) => k in map).map((k) => [k, map[k]] as const)) {
      if (dispatch.has(typeKey)) continue; // the first section that dispatches a type decides its View
      let view = views.get(viewId);
      if (!view) {
        const v = getView(repo, viewId);
        if (!v) continue;
        view = {
          viewId,
          viewName: `${v.namespace}/${v.name}`,
          types: [],
          fields: [...v.fieldViews]
            .sort((a, b) => a.order - b.order)
            .map((f) => ({
              fieldId: f.fieldId,
              name: fields.get(f.fieldId)?.name ?? f.fieldId,
              datatype: fields.get(f.fieldId)?.fieldType?.datatype,
              order: f.order,
              visible: f.visible !== false,
              hint: f.displayHint,
              label: f.displayLabel,
            })),
        };
        views.set(viewId, view);
      }
      view.types.push(typeKey);
      dispatch.set(typeKey, view);
    }
  }
  return dispatch;
}

/** The Composition tags (each one of them a whole tag) every tool must read the same way. */
export const DOCUMENT_TAG = "document";
/** Agents may write the document's members; without it they comment only (decision 82fbca88). */
export const AGENTS_WRITE_TAG = "agents-write";
/** `fill-only:<field name>`, after ADR-029's `layout:<name>` container tag. */
export const FILL_ONLY_PREFIX = "fill-only:";

/** What agents may do in a document of one kind; the engine enforces the guard built from it. */
export interface AgentPolicy {
  agentsWrite: boolean;
  /** Field names an agent may set only while empty. */
  fillOnlyFields: string[];
}

export interface DocumentKind {
  compositionId: string;
  /** `namespace/name` of the Composition, for display and help. */
  name: string;
  anchorTypeId: string;
  /** Member type key to its View: the types the outline offers. */
  dispatch: Map<string, BlockView>;
  policy: AgentPolicy;
}

/** Every Composition tagged `document` with an anchor type; a repository has few Compositions. */
export function findDocumentKinds(repo: SrsRepository): DocumentKind[] {
  const kinds: DocumentKind[] = [];
  const seen = new Set<string>(); // one summary per installed version; the engine resolves one per id
  for (const summary of listDocumentViews(repo)) {
    if (seen.has(summary.id)) continue;
    seen.add(summary.id);
    const c = getComposition(repo, summary.id); // summaries carry no tags
    if (!c?.tags?.includes(DOCUMENT_TAG)) continue;
    const anchorTypeId = c.rootTypeRefs?.[0]?.typeId;
    if (!anchorTypeId) continue;
    kinds.push({
      compositionId: c.id,
      name: `${c.namespace}/${c.name}`,
      anchorTypeId,
      dispatch: readDispatch(repo, c),
      policy: kindPolicy(c.tags),
    });
  }
  return kinds;
}

/** The agent policy a kind's Composition tags declare. */
export function kindPolicy(tags: string[]): AgentPolicy {
  return {
    agentsWrite: tags.includes(AGENTS_WRITE_TAG),
    fillOnlyFields: tags
      .filter((t) => t.startsWith(FILL_ONLY_PREFIX))
      .map((t) => t.slice(FILL_ONLY_PREFIX.length).trim())
      .filter((name) => name !== ""),
  };
}

/** The ids a document's guard protects. */
export interface DocumentIds {
  anchorId: string;
  containerId: string;
  stateId?: string | null;
  draftContainerId?: string | null;
  binContainerId?: string | null;
  /** The comments and references containers: the essay container declares them as children (srs-web#634), so the guard lists them add-only. */
  commentsContainerId?: string | null;
  referencesContainerId?: string | null;
}

/**
 * The agent write guard for one document. Without `agentsWrite`, the document, its draft and its Bin
 * are locked (agents comment via records and relations, never write the text). With it, they are
 * add-only: agents add members and write them, but only the writer removes, moves or replaces, so the
 * anchor and editor state stay in place; the anchor and state records themselves stay locked.
 * Fill-only fields apply to locked records only (the engine's rule), so under `agentsWrite` they guard
 * the anchor and state, not members. The comments and references containers are children of the
 * document container (srs-web#634, so a slice export carries them) and the engine guards a container's
 * whole closure, so they are listed add-only (srs-rust#1763): agents file into them, and cannot remove,
 * move or replace what is there.
 * The anchor and container ids are always listed: an empty one makes the engine refuse (fail closed).
 */
export function documentWriteGuard(ids: DocumentIds, policy: AgentPolicy): AgentWriteGuard {
  const areas = [
    ids.containerId,
    ...[ids.draftContainerId, ids.binContainerId].filter((x): x is string => !!x),
  ];
  const filing = [ids.commentsContainerId, ids.referencesContainerId].filter(
    (x): x is string => !!x
  );
  const instanceIds = [ids.anchorId, ...(ids.stateId ? [ids.stateId] : [])];
  return policy.agentsWrite
    ? {
        containerIds: [],
        addOnlyContainerIds: [...areas, ...filing],
        instanceIds,
        fillOnlyFields: policy.fillOnlyFields,
      }
    : {
        containerIds: areas,
        ...(filing.length ? { addOnlyContainerIds: filing } : {}),
        instanceIds,
        fillOnlyFields: policy.fillOnlyFields,
      };
}

/**
 * How the outline shows one member type, read from its View: the title is the type's identity field,
 * the body the first visible field after it (edited as the paragraph text is), and every other field
 * of the View is a small field under the body. Null when the View has no visible field.
 */
export interface MemberLayout {
  typeId: string;
  typeKey: string;
  /** What the writer calls it: the type's name in words ("script beat"). */
  name: string;
  titleField: string | null;
  bodyField: string;
  extra: FieldSlot[];
}

export function memberLayouts(repo: SrsRepository, kind: DocumentKind): MemberLayout[] {
  const out: MemberLayout[] = [];
  const types = listTypes(repo);
  for (const [typeKey, view] of kind.dispatch) {
    const t = types.find((x) => `${x.namespace}/${x.name}` === typeKey);
    if (!t) continue;
    const identity = getTypeIdentityField(repo, t.id);
    const title = view.fields.find((f) => f.fieldId === identity) ?? null;
    const body = view.fields.find((f) => f.visible && f !== title);
    if (!body) continue;
    out.push({
      typeId: t.id,
      typeKey,
      name: t.name.replaceAll(/[-_]/g, " "),
      titleField: title?.name ?? null,
      bodyField: body.name,
      extra: view.fields.filter((f) => f !== title && f !== body),
    });
  }
  return out;
}
