/**
 * Comments on any instance (srs-web#422). The comment Type and `comments-on` relation come from the
 * essay package (muDemocracy.org#229/#250), so comments exist only where that package is installed
 * (`commentsAvailable`, owner decision D4). Loading and creation are pass-through (ADR-001): the
 * engine stamps `createdBy` (RFC-046); everything here is grouping and presentation.
 */
import { localRelations } from "$lib/relation-ends.js";
import {
  createRecord,
  createRecordInContainer,
  createRelation,
  deleteRecord,
  listRelationTypes,
  listTypes,
  renderMarkdown,
} from "$lib/srs-client.js";
import type { Actor, SrsRepository, TypeSummary } from "$lib/srs-client.js";
import { recordsOfType, typeVersion } from "$lib/type-version.js";

/** `comment` type (muDemocracy.org#250): `comment_text` field; linked to its target by `comments-on`. */
export const COMMENT_TYPE_ID = "7482e41b-7d3d-4069-b165-ee509dacce22";
/** RelationTypeDefinition id of `com.mudemocracy.essay/comments-on` (comment -> target). */
export const COMMENTS_ON_TYPE_ID = "607009b0-310c-4eda-aad2-d079884ff85c";
/** The engine's relation filter / create input keys on the declared name, not the definition id. */
export const COMMENTS_ON = "com.mudemocracy.essay/comments-on";

/** SemanticOps comments package (srs-programme packages/comments, srs-web#527): preferred when installed. */
export const SO_COMMENT_TYPE_ID = "11cd0a5f-8c3f-4ec2-a055-5b9f56c5b0bc";
export const SO_COMMENTS_ON = "com.semanticops.comments/comments-on";

/** True for either package's `comments-on` relation key. */
export const isCommentsOn = (key: string): boolean => key === COMMENTS_ON || key === SO_COMMENTS_ON;

/** The content kinds a comment can carry (comments 1.1.0); response kinds are written by `respond`. */
export const CONTENT_KINDS = ["question", "objection", "evidence", "suggestion", "task"] as const;
export type ContentKind = (typeof CONTENT_KINDS)[number];

/** A task's state, from the latest `done` / `rejected` / `withdrawn` response on it (ruling ff946eb1). */
export interface TaskState {
  state: "open" | "done" | "rejected";
  /** The response's text, when it says more than its kind. */
  reason?: string;
  author?: Actor;
}

/** A comment on an instance; `author` is the engine-stamped `createdBy` (absent = unattributed). */
export interface Comment {
  id: string;
  text: string;
  createdAt: string;
  author?: Actor;
  /** Its kind (comments 1.1.0); absent on a plain or essay-package comment. */
  kind?: string;
  /** Only on a `task`. */
  task?: TaskState;
  /** The writer's current thumb on this comment (latest `agree` / `disagree` response; absent = none or withdrawn). */
  verdict?: Verdict;
}

/** A thumb: `agree` is up, `disagree` is down (ruling ff946eb1; cleared by `withdrawn`). */
export type Verdict = "agree" | "disagree";

const SETTLES = ["done", "rejected", "withdrawn"];
const VERDICTS = ["agree", "disagree", "withdrawn"];

/** Chronological order of two createdAt stamps (format-independent: Z, offsets, fractions); unparsable last. */
export const byTime = (a: string, b: string): number =>
  (Date.parse(a) || Number.POSITIVE_INFINITY) - (Date.parse(b) || Number.POSITIVE_INFINITY) || 0;

/**
 * The latest-by-time item per `keyFn` group, among items whose `kindOf` is in `kinds`. On a tie the
 * later input wins. Shared by `taskState` here and `currentAnswers` (link-proposals.ts) — both are
 * the same "latest response of a kind wins" reducer, one ungrouped, one grouped by author.
 */
export function latestByKind<T extends { createdAt: string }>(
  items: T[],
  kinds: readonly string[],
  kindOf: (item: T) => string,
  keyFn: (item: T) => string = () => ""
): Map<string, T> {
  const latest = new Map<string, T>();
  for (const item of items) {
    if (!kinds.includes(kindOf(item))) continue;
    const key = keyFn(item);
    const prev = latest.get(key);
    if (!prev || byTime(prev.createdAt, item.createdAt) <= 0) latest.set(key, item);
  }
  return latest;
}

/**
 * A task's state: the latest settling response wins, `withdrawn` reopens. Pure. Any author's response
 * counts (ponytail: an essay has one writer; per-author state when a second writer arrives).
 */
export function taskState(responses: Comment[]): TaskState {
  const latest = latestByKind(responses, SETTLES, (r) => r.kind ?? "").get("");
  if (!latest || latest.kind === "withdrawn") return { state: "open" };
  const state = latest.kind as "done" | "rejected";
  return {
    state,
    author: latest.author,
    ...(latest.text && latest.text !== state ? { reason: latest.text } : {}),
  };
}

/**
 * A comment's verdict, from the responses on it: the latest `agree`, `disagree` or `withdrawn` wins,
 * `withdrawn` clears. Pure. Any author's response counts (ponytail: an essay has one writer, as `taskState`).
 */
export function verdictOf(responses: Comment[]): Verdict | undefined {
  let latest: Comment | undefined;
  for (const r of responses)
    if (VERDICTS.includes(r.kind ?? "") && (!latest || byTime(latest.createdAt, r.createdAt) <= 0))
      latest = r;
  return latest?.kind === "agree" || latest?.kind === "disagree" ? latest.kind : undefined;
}

/** Up and down verdicts on one agent's comments. */
export interface VerdictTotals {
  up: number;
  down: number;
}

/**
 * Verdict totals per agent id (`createdBy`), counting the latest verdict on each of that agent's
 * comments (ruling ff946eb1). Only AI-authored comments count; a human's comment has no agent to tell.
 */
export function verdictTotals(comments: Record<string, Comment[]>): Record<string, VerdictTotals> {
  const out: Record<string, VerdictTotals> = {};
  for (const list of Object.values(comments))
    for (const c of list) {
      if (!c.verdict || c.author?.kind !== "ai") continue;
      out[c.author.id] ??= { up: 0, down: 0 };
      const t = out[c.author.id];
      if (c.verdict === "agree") t.up++;
      else t.down++;
    }
  return out;
}

/** Comment v2 (comments 1.1.0) adds `kind`; v1 has only `comment_text`. */
const KIND_SINCE = 2;

/** Whether comments can carry a kind, from a type listing: the SemanticOps comment v2 or later is installed (its package ships `comments-on` with it). */
export const kindsIn = (types: { id: string; version: number }[]): boolean =>
  types.some((t) => t.id === SO_COMMENT_TYPE_ID && t.version >= KIND_SINCE);

/** As `kindsIn`, reading the repository's types. */
export const kindsAvailable = (repo: SrsRepository): boolean => kindsIn(listTypes(repo));

/** Whether a comment type AND its `comments-on` relation are both installed, per package. */
function installed(repo: SrsRepository) {
  const types = listTypes(repo);
  const keys = listRelationTypes(repo);
  const has = (typeId: string, rel: string) =>
    types.some((t) => t.id === typeId) && keys.some((t) => t.key === rel);
  return { so: has(SO_COMMENT_TYPE_ID, SO_COMMENTS_ON), old: has(COMMENT_TYPE_ID, COMMENTS_ON) };
}

/** Feature detection: either package's comment type and `comments-on` relation are installed. */
export function commentsAvailable(repo: SrsRepository): boolean {
  const i = installed(repo);
  return i.so || i.old;
}

/** Last comment read per repository handle, keyed on the comments-on relation ids (srs-web#359). */
const commentCache = new WeakMap<object, { key: string; comments: Record<string, Comment[]> }>();

/**
 * Comments by target instance, oldest first by the engine's createdAt. One relation read per reload;
 * the comment records (immutable here) are re-read only when the set of comments-on relations
 * changed, which keeps a commit's reload cheap (~6 ms vs ~15 ms on a muSrs-sized repo, 50 comments).
 */
export function loadComments(repo: SrsRepository, types: TypeSummary[]): Record<string, Comment[]> {
  // ponytail: read old essay comment ids until essays depend on com.semanticops.comments, muDemocracy.org#305
  const rels = [SO_COMMENTS_ON, COMMENTS_ON].flatMap((relationType) =>
    localRelations(repo, { relationType })
  );
  const key = rels.map((r) => r.relationId).join(",");
  const hit = commentCache.get(repo);
  if (hit?.key === key) return hit.comments;
  const byId = new Map(
    [SO_COMMENT_TYPE_ID, COMMENT_TYPE_ID]
      .flatMap((id) => recordsOfType(repo, types, id))
      .map((r) => [r.instanceId, r])
  );
  const out: Record<string, Comment[]> = {};
  for (const rel of rels) {
    const r = byId.get(rel.sourceInstanceId);
    if (!r) continue;
    out[rel.targetInstanceId] ??= [];
    const text = r.fieldValues.comment_text;
    const kind = r.fieldValues.kind;
    out[rel.targetInstanceId].push({
      id: r.instanceId,
      text: typeof text === "string" ? text : "",
      createdAt: r.createdAt ?? "",
      author: r.createdBy,
      ...(typeof kind === "string" && kind ? { kind } : {}),
    });
  }
  for (const list of Object.values(out)) list.sort((a, b) => byTime(a.createdAt, b.createdAt));
  // Responses comment on the comment they answer, so they sit under its id, never in a thread.
  for (const list of Object.values(out))
    for (const c of list) {
      if (c.kind === "task") c.task = taskState(out[c.id] ?? []);
      const verdict = verdictOf(out[c.id] ?? []);
      if (verdict) c.verdict = verdict;
    }
  commentCache.set(repo, { key, comments: out });
  return out;
}

/**
 * Reply on an instance: a comment record + `comments-on` (comment -> target). With `containerId`
 * (an essay's comments container, srs-web#494) the record is created into it in the same call.
 */
export function addComment(
  repo: SrsRepository,
  targetId: string,
  text: string,
  containerId?: string | null,
  kind?: ContentKind
): void {
  const so = installed(repo).so;
  // Write the SemanticOps pair when installed, else the essay pair.
  const [typeId, relationType] = so
    ? [SO_COMMENT_TYPE_ID, SO_COMMENTS_ON]
    : [COMMENT_TYPE_ID, COMMENTS_ON];
  const v = typeVersion(repo, typeId);
  // A kind exists only on the SemanticOps comment v2; elsewhere it is dropped, never sent.
  const input = {
    fieldValues: { comment_text: text, ...(so && v >= KIND_SINCE && kind ? { kind } : {}) },
  };
  const rec = containerId
    ? createRecordInContainer(repo, containerId, typeId, v, input)
    : createRecord(repo, typeId, v, input);
  try {
    createRelation(repo, {
      relationType,
      sourceInstanceId: rec.instanceId,
      targetInstanceId: targetId,
    });
  } catch (e) {
    // Not atomic in the engine: do not leave an orphan comment record behind.
    try {
      deleteRecord(repo, rec.instanceId);
    } catch {}
    throw e;
  }
}

/** Threads longer than this keep only the newest this-many comments open; the rest sit behind "N earlier comments". */
export const EARLIER_THRESHOLD = 8;

/** Consecutive comments by the same actor id (or consecutive unattributed ones) form one run. */
export function groupRuns(comments: Comment[]): Comment[][] {
  const runs: Comment[][] = [];
  for (const c of comments) {
    const last = runs.at(-1);
    if (last && last[0].author?.id === c.author?.id) last.push(c);
    else runs.push([c]);
  }
  return runs;
}

/** A comment as one line of plain text: the sanitised renderMarkdown output's textContent (no second markdown grammar, never injected as HTML). */
export function plainText(md: string): string {
  const doc = new DOMParser().parseFromString(renderMarkdown(md), "text/html");
  return (doc.body.textContent ?? "").replace(/\s+/g, " ").trim();
}
