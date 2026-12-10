/**
 * The writer's AttentionState (srs-rust#1344, srs-web#514): where the writer is looking, set in the
 * core so connected agents can read it. This module only names the target and calls the core
 * setter; what attention means, who may hold it and how it is shared are the engine's.
 *
 * Attention lives in memory in the core and is never written to the corpus. A repository without a
 * session actor refuses the call; that is not an editing failure, so it is swallowed here.
 */
import type { SrsRepository } from "./srs-client.js";

/** What the writer is looking at: the core's `AttentionState` (`recordId` and `fieldId` optional). */
export interface Attention {
  containerId: string;
  recordId?: string;
  fieldId?: string;
}

/** The slice of a DOM element this module reads: `closest` and the block id it finds. */
interface BlockLike {
  closest(selector: string): { dataset?: { blockId?: string } } | null;
}

/** The paragraph (block) a focus event landed in, or undefined when focus is outside any block. */
export function blockIdOf(target: unknown): string | undefined {
  const el = target as Partial<BlockLike> | null;
  if (!el || typeof el.closest !== "function") return undefined;
  return el.closest("[data-block-id]")?.dataset?.blockId || undefined;
}

type AttentionRepo = Pick<SrsRepository, "set_attention" | "clear_attention">;

/** Focus entered `target`: the writer attends to its paragraph. Focus on no paragraph sets nothing. */
export function attendTo(repo: AttentionRepo, containerId: string, target: unknown): void {
  const recordId = blockIdOf(target);
  if (!recordId) return;
  try {
    repo.set_attention(JSON.stringify({ containerId, recordId } satisfies Attention));
  } catch {
    // No session actor (or a store that refuses): attention is advisory, never block the editor.
  }
}

/**
 * Focus left a paragraph for `next`. Moving to another paragraph is the next `attendTo`'s job
 * (its focusin follows); leaving the paragraphs altogether clears the writer's attention.
 */
export function leave(repo: AttentionRepo, next: unknown): void {
  if (blockIdOf(next)) return;
  try {
    repo.clear_attention();
  } catch {
    // As above: advisory.
  }
}
