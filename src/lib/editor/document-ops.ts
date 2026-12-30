/**
 * document-ops.ts — thin wrappers over the chain-splice + container-create
 * WASM bindings for mutating a blueprint-driven document's component list.
 *
 * Shared by `BlueprintDocumentEditor` and `GuidesShell` (srs-web#322): one
 * implementation of insert/move/remove, so both clients agree on how a
 * document's `precedes` chain and container membership are kept in sync.
 *
 * ADR-001: zero SRS semantics in TypeScript — each op is a direct call into
 * the WASM chain-splice/container/record bindings; no chain rebuilding or
 * relation traversal happens here.
 */

import { neighbourEnd } from "$lib/relation-ends.js";
import {
  type CreateRecordInput,
  type FieldValues,
  type SrsRecord,
  type SrsRepository,
  containersForInstance,
  createRecordInContainer,
  createRelation,
  deleteRecord,
  getContainer,
  insertIntoPrecedesChain,
  moveInPrecedesChain,
  neighbours,
  removeContainerMember,
  removeFromPrecedesChain,
} from "$lib/srs-client.js";

export interface InsertComponentInput {
  typeId: string;
  typeVersion: number;
  containerId: string;
  /** Insert immediately after this instance's chain position. Omit both anchors for the document's first component. */
  afterId?: string;
  /** Insert immediately before this instance's chain position. */
  beforeId?: string;
  fieldValues?: FieldValues;
}

/**
 * Create a new component record in `containerId`, then splice it into the
 * `precedes` chain at the given position. When neither `afterId` nor
 * `beforeId` is given (an empty document's first component), the chain
 * splice is skipped — there is nothing to link to yet.
 */
export function insertComponent(
  repo: SrsRepository,
  input: InsertComponentInput,
  onMutation: () => void = () => {}
): SrsRecord {
  const created = createRecordInContainer(
    repo,
    input.containerId,
    input.typeId,
    input.typeVersion,
    {
      fieldValues: input.fieldValues ?? {},
    } satisfies CreateRecordInput
  );
  if (input.afterId !== undefined || input.beforeId !== undefined) {
    insertIntoPrecedesChain(repo, {
      instanceId: created.instanceId,
      afterId: input.afterId,
      beforeId: input.beforeId,
    });
  }
  onMutation();
  return created;
}

export interface InsertChildInput {
  /** The group/parent block this child nests under — the `contains` relation's source. */
  parentId: string;
  typeId: string;
  typeVersion: number;
  containerId: string;
  /** Insert immediately after this sibling (another child of the same parent). Omit for the parent's first child. */
  afterId?: string;
  fieldValues?: FieldValues;
}

/**
 * Create a new child record inside `parentId`'s group: create the record (and
 * container membership, in one WASM call), assert the `contains` relation
 * parent → child, then splice it into the `precedes` chain after the last
 * sibling. When there is no `afterId` (the parent's first child), the chain
 * splice is skipped — there is no sibling to link to yet.
 */
export function insertChild(
  repo: SrsRepository,
  input: InsertChildInput,
  onMutation: () => void = () => {}
): SrsRecord {
  const created = createRecordInContainer(
    repo,
    input.containerId,
    input.typeId,
    input.typeVersion,
    {
      fieldValues: input.fieldValues ?? {},
    } satisfies CreateRecordInput
  );
  createRelation(repo, {
    relationType: "contains",
    sourceInstanceId: input.parentId,
    targetInstanceId: created.instanceId,
  });
  if (input.afterId !== undefined) {
    insertIntoPrecedesChain(repo, { instanceId: created.instanceId, afterId: input.afterId });
  }
  onMutation();
  return created;
}

export interface MoveComponentInput {
  instanceId: string;
  afterId?: string;
  beforeId?: string;
}

/** Move an already-chained component to a new position. */
export function moveComponent(
  repo: SrsRepository,
  input: MoveComponentInput,
  onMutation: () => void = () => {}
): void {
  moveInPrecedesChain(repo, input);
  onMutation();
}

export interface RemoveComponentInput {
  instanceId: string;
  containerId: string;
  /**
   * A nested child carries an inbound `contains` relation from its parent
   * block — `delete_record`'s inbound-relations gate (srs-rust#1025) refuses
   * to delete it unless `cascade` is set, in which case the incident
   * `contains` edge is removed along with the record (no separate relation
   * delete needed). Stays `false` for a top-level block, so one that another
   * record links to is refused.
   */
  cascade?: boolean;
}

/**
 * Unlink a component from its chain, drop it from container membership, then delete the record.
 *
 * The delete comes last and the engine may refuse it, so ask first (srs-web#885) and refuse the whole
 * removal before anything is written. It refuses a record that is a container's anchor or identity,
 * and without `cascade` one that is the target of any relation. Only the one `precedes` link that is
 * spliced out here does not count.
 */
export function removeComponent(
  repo: SrsRepository,
  input: RemoveComponentInput,
  onMutation: () => void = () => {}
): void {
  const heads = containersForInstance(repo, input.instanceId)
    .map((c) => getContainer(repo, c.containerId))
    .find((c) => [c.anchorInstanceId, c.identityInstanceId].includes(input.instanceId));
  if (heads)
    throw new Error(
      `Not removed, because it is the main record of “${heads.title || "a document"}”`
    );
  const inbound = input.cascade
    ? []
    : neighbours(repo, input.instanceId, { direction: "in" }).neighbours;
  const before = inbound.filter((n) => n.relationType === "precedes" && !n.neighbour.repositoryId);
  const links = before.length > 1 ? inbound : inbound.filter((n) => !before.includes(n));
  if (links.length > 0) {
    const by = links
      .slice(0, 3)
      .map((n) => `${neighbourEnd(n.neighbour).label} (${n.relationType})`);
    const more = links.length > 3 ? ` and ${links.length - 3} more` : "";
    throw new Error(`Not removed, because other records link to it: ${by.join(", ")}${more}`);
  }
  removeFromPrecedesChain(repo, { instanceId: input.instanceId });
  removeContainerMember(repo, input.containerId, input.instanceId);
  deleteRecord(repo, input.instanceId, input.cascade ?? false);
  onMutation();
}
