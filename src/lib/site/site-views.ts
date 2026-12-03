/**
 * A website, read from its own package (ADR-029, srs-web#680): the Composition tagged `site` names
 * the page type (`rootTypeRefs`) and, through `typeDispatch`, the View that draws each block type.
 * A View's field views say the order and whether a field is on the site (`visible`, `displayHint`:
 * brief, setting or key). Generic: no site is named here.
 */
import { type BlockView, readDispatch } from "$lib/document-kinds.js";
import { type SrsRepository, getComposition, listDocumentViews } from "$lib/srs-client.js";

export type { BlockView, FieldSlot } from "$lib/document-kinds.js";

export interface Site {
  compositionId: string;
  pageTypeId: string;
  /** Type key (`namespace/name`) to the View that draws it. */
  dispatch: Map<string, BlockView>;
}

export const SITE_TAG = "site";

/** The repository's site, or null when no Composition is tagged `site`. */
export function findSite(repo: SrsRepository): Site | null {
  // Summaries carry no tags, so each candidate is read whole; a repository has few Compositions.
  for (const summary of listDocumentViews(repo)) {
    const c = getComposition(repo, summary.id);
    if (!c?.tags?.includes(SITE_TAG)) continue;
    const pageTypeId = c.rootTypeRefs?.[0]?.typeId;
    if (!pageTypeId) continue;
    const dispatch = readDispatch(repo, c);
    return { compositionId: c.id, pageTypeId, dispatch };
  }
  return null;
}

export const viewFor = (site: Site, typeKey: string): BlockView | null =>
  site.dispatch.get(typeKey) ?? null;

/** The block types a page may hold: those the site's Composition dispatches to a View. */
export const offeredTypes = (site: Site): string[] => [...site.dispatch.keys()];

/** The field names a View marks as brief: editor-only, never on the site. */
export const briefFields = (view: BlockView): Set<string> =>
  new Set(view.fields.filter((f) => f.hint === "brief").map((f) => f.name));
