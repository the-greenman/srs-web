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

import {
  type ChainSpliceResult,
  type CreateRecordInput,
  type FieldValues,
  type SrsRecord,
  type SrsRepository,
  addContainerMember,
  createRecordInContainer,
  createRelation,
  deleteRecord,
  getContainer,
  insertIntoPrecedesChain,
  moveInPrecedesChain,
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
   * delete needed). A top-level block usually has none and stays `false`; if
   * something else links to it the engine refuses and the removal is undone.
   */
  cascade?: boolean;
}

/**
 * Unlink a component from its chain, drop it from container membership, then delete the record.
 *
 * All or nothing (srs-web#885): the engine may refuse the delete (an inbound relation from
 * another record, possibly from another repository), and by then the block has already left
 * the document. When the delete throws, the membership and the chain neighbours are put back
 * through the same bindings and the error is rethrown for the caller to show.
 */
export function removeComponent(
  repo: SrsRepository,
  input: RemoveComponentInput,
  onMutation: () => void = () => {}
): void {
  const entries = getContainer(repo, input.containerId).memberInstanceIds ?? [];
  const position = entries.findIndex((e) => e.instanceId === input.instanceId);
  const depth = position >= 0 ? entries[position].depth : undefined;

  const unlinked = removeFromPrecedesChain(repo, { instanceId: input.instanceId });
  try {
    removeContainerMember(repo, input.containerId, input.instanceId);
    try {
      deleteRecord(repo, input.instanceId, input.cascade ?? false);
    } catch (e) {
      if (position >= 0)
        addContainerMember(repo, input.containerId, input.instanceId, position, depth);
      throw e;
    }
  } catch (e) {
    restoreChain(repo, input.instanceId, unlinked);
    throw e;
  }
  onMutation();
}

/** Splice the instance back between the neighbours the removal reconnected. */
function restoreChain(repo: SrsRepository, instanceId: string, unlinked: ChainSpliceResult): void {
  const before = unlinked.removed.find((r) => r.targetInstanceId === instanceId);
  const after = unlinked.removed.find((r) => r.sourceInstanceId === instanceId);
  if (before) insertIntoPrecedesChain(repo, { instanceId, afterId: before.sourceInstanceId });
  else if (after) insertIntoPrecedesChain(repo, { instanceId, beforeId: after.targetInstanceId });
}
