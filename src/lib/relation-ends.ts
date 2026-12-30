/**
 * Where a relation's ends are (RFC-062, srs-web#876). One end may be in another repository, named by
 * `sourceRepositoryId` or `targetRepositoryId`; absent means here. A record there can have the same
 * instance id as one here, so an id read from an end means a local record only when that end is local.
 * This is the one place that decides it.
 *
 * Follow ends with `localRelations`. Use `listRelations` when a link to another repository matters: to
 * keep it, to show it, or to say that no link exists.
 */
import {
  type Neighbour,
  type RelationListFilter,
  type SrsRelation,
  type SrsRepository,
  listRelations,
} from "$lib/srs-client.js";

export type RelationEnds = Pick<SrsRelation, "sourceRepositoryId" | "targetRepositoryId">;

/** Both ends are here: its two ids name local records. */
export const isLocal = (r: RelationEnds): boolean => !r.sourceRepositoryId && !r.targetRepositoryId;

/** The relations whose two ends are both here: the default for whoever follows an end. */
export const localRelations = (repo: SrsRepository, filter?: RelationListFilter): SrsRelation[] =>
  listRelations(repo, filter).filter(isLocal);

/** Whether the far end of an edge read from one record is in another repository. */
export const farIsForeign = (r: RelationEnds & { direction: "in" | "out" }): boolean =>
  !!(r.direction === "out" ? r.targetRepositoryId : r.sourceRepositoryId);

/** What stands for a record in another repository: plain text, never a link. */
export const foreignLabel = (instanceId: string): string =>
  `In another repository (${instanceId.slice(0, 8)})`;

/**
 * A neighbour as the id and label a list or a map shows. One in another repository gets an id no record
 * here has, so nothing that looks it up finds the local record with the same instance id.
 */
export const neighbourEnd = (
  n: Neighbour["neighbour"]
): { id: string; label: string; foreign?: true } =>
  n.repositoryId
    ? { id: `${n.repositoryId}/${n.instanceId}`, label: foreignLabel(n.instanceId), foreign: true }
    : { id: n.instanceId, label: n.label };
