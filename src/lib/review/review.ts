/**
 * Review: everything in the open repository that waits for a person, in one queue, each ask with where
 * it came from. Before this the asks sat in different places by kind: a proposed decision was ratified
 * from a command line, a suggested record ticked on the Method board (some kinds only), an agent's
 * suggestion answered in one record's Discussion. Here they are one list, and each ask carries its
 * origin: who made it, the conversation it belongs to and the person's own words it derives from.
 *
 * Three kinds of ask, each read through the mechanism that already records its answer:
 *  - decision: a record whose lifecycle state is `proposed`; answered by a lifecycle transition.
 *  - suggestion: a member of the Suggestions container; a tick forks it into Affirmed, a deny moves it
 *    to Set aside (the Method editor's acts, for a record of any type).
 *  - comment: an agent's `suggestion`, `question` or open `task` comment that nobody has answered;
 *    answered by an agree or disagree response.
 * A fourth answer fits every kind: "I cannot review this" (decision d1aa198b), an objection comment
 * that takes the ask out of the queue and tells the agent why.
 *
 * Thin composition of engine reads (ADR-001): the engine owns lifecycles, membership and relations;
 * this file only groups them for display. ponytail: which lifecycle state means "waiting for a person"
 * is read by its key (`proposed`); the engine knows each lifecycle's states but has no query for
 * "awaiting a decision". Move the rule into the core when a second state name appears.
 */
import { addComment, isCommentsOn, kindsAvailable, loadComments } from "$lib/comments.js";
import type { Comment } from "$lib/comments.js";
import { respond } from "$lib/link-proposals.js";
import {
  CONTAINER_TITLES,
  affirmRecord,
  entityOf,
  loadMethod,
  moveToContainer,
} from "$lib/method/method-document.js";
import type { ContainerKey, MethodContainers } from "$lib/method/method-document.js";
import {
  contextRecord,
  forkRecord,
  getAllowedLifecycleTransitions,
  getContainer,
  getNote,
  listContainers,
  listRecords,
  listRelations,
  listTypes,
  transitionRecord,
} from "$lib/srs-client.js";
import type {
  Actor,
  AgentWriteGuard,
  AllowedTransitionEntry,
  NoteInstance,
  SrsRecord,
  SrsRelation,
  SrsRepository,
} from "$lib/srs-client.js";

export type AskKind = "decision" | "suggestion" | "comment";
export const ASK_KIND_LABEL: Record<AskKind, string> = {
  decision: "Decision",
  suggestion: "Suggested record",
  comment: "Agent's question",
};

/** The lifecycle state that means "put to a person". */
export const PROPOSED = "proposed";
const DERIVED_FROM = "derived-from";
/** How far `derived-from` is followed from an ask towards a person's words. */
const MAX_HOPS = 4;
/** Opens the objection comment that returns an ask unanswered (decision d1aa198b). */
export const CANNOT_REVIEW = "Cannot review this from here";
/** Comment kinds that ask a person something. */
const ASKING_KINDS = ["suggestion", "question", "task"];

/** A person's words an ask traces back to: a note, quoted verbatim. */
export interface OriginWords {
  id: string;
  title: string;
  words: string;
  /** Who said it and when, as the note's source section tells it. */
  source: string;
  /** True: the ask derives from these words. False: they are only in the same conversation. */
  direct: boolean;
}

/** Where an ask came from. `key` groups asks of one origin; "" = none recorded. */
export interface Origin {
  key: string;
  title: string;
  /** The conversation container, when the origin is one. */
  containerId?: string;
  words: OriginWords[];
  /** Records between the ask and the words (`derived-from`, nearest first). */
  via: { id: string; label: string }[];
}

export interface Ask {
  /** The instance the answer is written against: the record, or the comment for a comment ask. */
  id: string;
  kind: AskKind;
  title: string;
  /** The record to read: the ask itself, or the record a comment ask is about. */
  subjectId: string;
  subjectLabel: string;
  typeName: string;
  /** A comment ask's own text and kind. */
  text?: string;
  commentKind?: string;
  madeBy?: Actor;
  madeAt?: string;
  /** Lifecycle state, for a decision. */
  state?: string;
  /** Containers that hold the subject, other than the decision containers and its conversation. */
  places: { containerId: string; title: string }[];
  origin: Origin;
  /** The viewer has answered "I cannot review this"; out of the queue until asked again. */
  returned: boolean;
}

export interface ReviewGroup {
  key: string;
  title: string;
  origin: Origin;
  asks: Ask[];
}

export interface ReviewModel {
  asks: Ask[];
  /** Asks by origin: conversations newest first (their titles start with a date), no origin last. */
  groups: ReviewGroup[];
  containers: MethodContainers;
  /** Whether "I cannot review this" can be recorded (the comments package with kinds). */
  canReturn: boolean;
}

/** A container reduced to what origin needs. */
export interface ReviewContainer {
  containerId: string;
  title: string;
  memberIds: string[];
  /** The identity note is tagged `conversation`. */
  isConversation: boolean;
}

/** Plain inputs to `buildReview`, so the queue and its origins are testable without the engine. */
export interface ReviewInput {
  records: SrsRecord[];
  notes: NoteInstance[];
  /** Every `derived-from` relation. */
  derivedFrom: SrsRelation[];
  containers: ReviewContainer[];
  decisionContainers: MethodContainers;
  comments: Record<string, Comment[]>;
  canReturn?: boolean;
}

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const WORD_SECTIONS = ["narrative", "verbatim", "words"];
const SOURCE_SECTIONS = ["source", "context", "occasion"];

/**
 * A vignette's words: the section a person's words are recorded in (`narrative`, or the `verbatim` /
 * `words` that later notes use), else the first section that is not about the source.
 */
export function noteWords(n: NoteInstance): string {
  const sections = n.sections ?? [];
  const named = sections.find((s) => WORD_SECTIONS.includes(s.name ?? ""));
  const first = sections.find((s) => !SOURCE_SECTIONS.includes(s.name ?? ""));
  return (named ?? first)?.content ?? "";
}
const noteSource = (n: NoteInstance): string =>
  (n.sections ?? []).find((s) => SOURCE_SECTIONS.includes(s.name ?? ""))?.content ?? "";

const NO_ORIGIN: Origin = { key: "", title: "No origin recorded", words: [], via: [] };

/** The queue, pure. One ask per instance; a decision beats a suggestion beats a comment. */
export function buildReview(input: ReviewInput): ReviewModel {
  const records = new Map(input.records.map((r) => [r.instanceId, r]));
  const notes = new Map(input.notes.map((n) => [n.instanceId, n]));
  const label = (id: string): string => {
    const r = records.get(id);
    if (r) return r.displayLabel || str(r.fieldValues.title) || id;
    return notes.get(id)?.title || id;
  };
  const sourcesOf = new Map<string, string[]>();
  for (const rel of input.derivedFrom)
    sourcesOf.set(rel.sourceInstanceId, [
      ...(sourcesOf.get(rel.sourceInstanceId) ?? []),
      rel.targetInstanceId,
    ]);
  const holders = new Map<string, ReviewContainer[]>();
  for (const c of input.containers)
    for (const id of c.memberIds) holders.set(id, [...(holders.get(id) ?? []), c]);
  const decisionIds = new Set(Object.values(input.decisionContainers));
  const members = (k: ContainerKey): Set<string> =>
    new Set(
      input.containers.find((c) => c.containerId === input.decisionContainers[k])?.memberIds ?? []
    );
  const affirmed = members("affirmed");
  const setAside = members("setAside");
  const suggested = members("suggestions");
  // A suggestion with an affirmed fork is answered: the fork (derived-from it) stands for it.
  const forked = new Set(
    input.derivedFrom.filter((r) => affirmed.has(r.sourceInstanceId)).map((r) => r.targetInstanceId)
  );

  const asWords = (n: NoteInstance, direct: boolean): OriginWords => ({
    id: n.instanceId,
    title: n.title ?? "",
    words: noteWords(n),
    source: noteSource(n),
    direct,
  });
  const conversationOf = (id: string): ReviewContainer | undefined =>
    (holders.get(id) ?? []).find((c) => c.isConversation);

  /** Where `id` came from: the words it derives from, else the conversation that holds it. */
  const originOf = (id: string): Origin => {
    const words: OriginWords[] = [];
    const via: Origin["via"] = [];
    const seen = new Set([id]);
    let frontier = [id];
    for (let hop = 0; hop < MAX_HOPS && frontier.length; hop++) {
      const next: string[] = [];
      for (const from of frontier)
        for (const to of sourcesOf.get(from) ?? []) {
          if (seen.has(to)) continue;
          seen.add(to);
          const note = notes.get(to);
          if (note) words.push(asWords(note, true));
          else if (records.has(to)) {
            via.push({ id: to, label: label(to) });
            next.push(to);
          }
        }
      frontier = next;
    }
    const conversation =
      conversationOf(id) ??
      words.map((w) => conversationOf(w.id)).find((c) => !!c) ??
      via.map((v) => conversationOf(v.id)).find((c) => !!c);
    if (!conversation && words.length === 0) return NO_ORIGIN;
    if (!conversation)
      return {
        key: `words:${words[0].id}`,
        title: words[0].title || "A person's words",
        words,
        via,
      };
    // No direct words: show the conversation's own, so the ask is read beside what was said.
    const shown =
      words.length > 0
        ? words
        : conversation.memberIds
            .map((m) => notes.get(m))
            .filter((n): n is NoteInstance => !!n?.tags?.includes("vignette"))
            .map((n) => asWords(n, false));
    return {
      key: conversation.containerId,
      title: conversation.title,
      containerId: conversation.containerId,
      words: shown,
      via,
    };
  };
  const placesOf = (id: string, origin: Origin): Ask["places"] =>
    (holders.get(id) ?? [])
      .filter((c) => !decisionIds.has(c.containerId) && c.containerId !== origin.containerId)
      .map(({ containerId, title }) => ({ containerId, title }));
  const returnedBy = (id: string): boolean =>
    (input.comments[id] ?? []).some(
      (c) =>
        c.kind === "objection" && c.author?.kind === "human" && c.text.startsWith(CANNOT_REVIEW)
    );

  const asks = new Map<string, Ask>();
  const recordAsk = (r: SrsRecord, kind: AskKind): void => {
    if (asks.has(r.instanceId)) return;
    const origin = originOf(r.instanceId);
    asks.set(r.instanceId, {
      id: r.instanceId,
      kind,
      title: label(r.instanceId),
      subjectId: r.instanceId,
      subjectLabel: label(r.instanceId),
      typeName: r.typeName ?? "record",
      madeBy: r.createdBy,
      madeAt: r.createdAt,
      state: r.lifecycle || undefined,
      places: placesOf(r.instanceId, origin),
      origin,
      returned: returnedBy(r.instanceId),
    });
  };
  for (const r of input.records) if (r.lifecycle === PROPOSED) recordAsk(r, "decision");
  for (const r of input.records) {
    const id = r.instanceId;
    if (suggested.has(id) && !affirmed.has(id) && !setAside.has(id) && !forked.has(id))
      recordAsk(r, "suggestion");
  }
  for (const [targetId, list] of Object.entries(input.comments)) {
    const subject = records.get(targetId);
    // A comment on a note still asks; a comment on nothing readable does not.
    if (!subject && !notes.has(targetId)) continue;
    for (const c of list) {
      if (!ASKING_KINDS.includes(c.kind ?? "") || c.author?.kind !== "ai" || asks.has(c.id))
        continue;
      if (c.verdict || (c.kind === "task" && c.task?.state !== "open")) continue;
      const own = originOf(c.id);
      const origin = own.key ? own : originOf(targetId);
      asks.set(c.id, {
        id: c.id,
        kind: "comment",
        title: firstLine(c.text),
        subjectId: targetId,
        subjectLabel: label(targetId),
        typeName: subject?.typeName ?? "note",
        text: c.text,
        commentKind: c.kind,
        madeBy: c.author,
        madeAt: c.createdAt,
        places: placesOf(targetId, origin),
        origin,
        returned: returnedBy(c.id),
      });
    }
  }

  const all = [...asks.values()].sort(
    (a, b) => (b.madeAt ?? "").localeCompare(a.madeAt ?? "") || a.title.localeCompare(b.title)
  );
  return {
    asks: all,
    groups: groupByOrigin(all),
    containers: input.decisionContainers,
    canReturn: input.canReturn ?? false,
  };
}

/** A comment's first line without markdown emphasis, cut to a title's length. */
function firstLine(text: string): string {
  const line = (text.split("\n").find((l) => l.trim()) ?? "").replace(/[*_`#>]/g, "").trim();
  return line.length > 120 ? `${line.slice(0, 117)}...` : line;
}

/** Asks by origin, in the order of `asks`; groups newest title first, "No origin recorded" last. */
export function groupByOrigin(asks: Ask[]): ReviewGroup[] {
  const groups = new Map<string, ReviewGroup>();
  for (const ask of asks) {
    const g = groups.get(ask.origin.key) ?? {
      key: ask.origin.key,
      title: ask.origin.title,
      origin: ask.origin,
      asks: [],
    };
    g.asks.push(ask);
    groups.set(g.key, g);
  }
  return [...groups.values()].sort(
    (a, b) => (a.key === "" ? 1 : 0) - (b.key === "" ? 1 : 0) || b.title.localeCompare(a.title)
  );
}

/** Last queue per repository handle, keyed on the engine write epoch (as method-document.ts). */
const cache = new WeakMap<object, { epoch: number; value: ReviewModel }>();

/** The queue for `repo`. */
export function loadReview(repo: SrsRepository): ReviewModel {
  const epoch = repo.write_epoch();
  const hit = cache.get(repo);
  if (hit?.epoch === epoch) return hit.value;
  const noteCache = new Map<string, NoteInstance | null>();
  const note = (id: string): NoteInstance | null => {
    if (!noteCache.has(id)) noteCache.set(id, getNote(repo, id));
    return noteCache.get(id) ?? null;
  };
  const summaries = listContainers(repo);
  const decisionContainers: MethodContainers = {};
  for (const key of Object.keys(CONTAINER_TITLES) as ContainerKey[]) {
    const id = summaries.find((c) => c.title === CONTAINER_TITLES[key])?.containerId;
    if (id) decisionContainers[key] = id;
  }
  const containers: ReviewContainer[] = summaries.map((c) => {
    const full = getContainer(repo, c.containerId);
    const identity = full.identityInstanceId ? note(full.identityInstanceId) : null;
    return {
      containerId: c.containerId,
      title: c.title,
      memberIds: (full.memberInstanceIds ?? []).map((e) => e.instanceId),
      isConversation: !!identity?.tags?.includes("conversation"),
    };
  });
  const records = listRecords(repo);
  const recordIds = new Set(records.map((r) => r.instanceId));
  const derivedFrom = listRelations(repo, { relationType: DERIVED_FROM });
  const types = listTypes(repo);
  const comments = loadComments(repo, types);
  // Notes worth reading: the ends of derived-from, comment targets, and conversations' members.
  const noteIds = new Set<string>();
  const want = (id: string) => {
    if (!recordIds.has(id)) noteIds.add(id);
  };
  for (const r of derivedFrom) want(r.targetInstanceId);
  for (const id of Object.keys(comments)) want(id);
  for (const c of containers) if (c.isConversation) c.memberIds.forEach(want);
  const value = buildReview({
    records,
    notes: [...noteIds].map(note).filter((n): n is NoteInstance => !!n),
    derivedFrom,
    containers,
    decisionContainers,
    comments,
    canReturn: kindsAvailable(repo),
  });
  cache.set(repo, { epoch, value });
  return value;
}

/** One link at the subject, for the context list. */
export interface AskLink {
  relationId: string;
  /** The relation type key, as the engine names it. */
  relationType: string;
  direction: "in" | "out";
  otherId: string;
  otherLabel: string;
  otherType: string;
}

/** What the subject links to and what links to it (structure and sequence left out), read on demand. */
export function loadAskLinks(repo: SrsRepository, subjectId: string): AskLink[] {
  try {
    // Comments have their own panel, and derived-from is the origin above.
    return contextRecord(repo, subjectId, undefined, ["composition", "sequence"])
      .relations.filter((r) => !isCommentsOn(r.relationType) && r.relationType !== DERIVED_FROM)
      .map((r) => {
        const out = r.direction === "out";
        const otherId = out ? r.targetInstanceId : r.sourceInstanceId;
        const n = r.neighbour;
        const title = n?.kind === "record" ? str(n.fieldValues.title) : (n?.title ?? "");
        return {
          relationId: r.relationId,
          relationType: r.relationType,
          direction: r.direction,
          otherId,
          otherLabel: (out ? r.targetLabel : r.sourceLabel) || title || otherId,
          otherType: n?.kind === "record" ? n.typeName : (n?.kind ?? ""),
        };
      });
  } catch {
    return []; // a note has no record context
  }
}

/** The lifecycle moves the engine allows on a decision ask; none for the other kinds. */
export function askTransitions(repo: SrsRepository, ask: Ask): AllowedTransitionEntry[] {
  if (ask.kind !== "decision") return [];
  return getAllowedLifecycleTransitions(repo, ask.id)?.transitions ?? [];
}

/** Answer a decision ask with one of the engine's transitions. */
export function transitionAsk(repo: SrsRepository, ask: Ask, transition: string): void {
  transitionRecord(repo, ask.id, { byTransition: transition });
}

/**
 * Tick a suggestion: fork it into Affirmed with its relations, as the Method editor does (a method
 * record keeps that editor's carry rule; a record of any other type carries all its relations).
 */
export function tickAsk(repo: SrsRepository, m: ReviewModel, ask: Ask): void {
  const method = loadMethod(repo);
  const item = method.byId.get(ask.id);
  if (item) {
    affirmRecord(repo, method, ask.id, entityOf(item));
    return;
  }
  const affirmed = m.containers.affirmed;
  if (!affirmed) throw new Error(`This repository has no ${CONTAINER_TITLES.affirmed} container`);
  forkRecord(repo, affirmed, ask.id, { targetContainer: affirmed, carryRelations: "all" });
}

/** Deny a suggestion: move it to Set aside (reversible on the Method board). */
export function denyAsk(repo: SrsRepository, ask: Ask): void {
  moveToContainer(repo, loadMethod(repo), ask.id, "setAside");
}

/** Answer a comment ask: agree or disagree, with an optional reason. */
export function answerAsk(
  repo: SrsRepository,
  ask: Ask,
  answer: "agree" | "disagree",
  reason = ""
): void {
  respond(repo, ask.id, answer, reason);
}

/**
 * "I cannot review this" (decision d1aa198b): an objection comment on the ask that says why. The ask
 * leaves the queue unanswered, and the comment is what the agent that asked reads.
 */
export function returnAsk(repo: SrsRepository, ask: Ask, reason: string): void {
  const why = reason.trim();
  addComment(repo, ask.id, why ? `${CANNOT_REVIEW}: ${why}` : CANNOT_REVIEW, null, "objection");
}

/** Agents stay out of the person's layers (Affirmed, Set aside) while the queue is open, as on the Method board. */
export function reviewWriteGuard(m: ReviewModel): AgentWriteGuard | null {
  const containerIds = [m.containers.affirmed, m.containers.setAside].filter(
    (id): id is string => !!id
  );
  return containerIds.length ? { containerIds, instanceIds: [], fillOnlyFields: [] } : null;
}
