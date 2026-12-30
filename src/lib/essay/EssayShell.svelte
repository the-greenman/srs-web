<!--
  EssayShell — the writing surface of the agent-supported essay editor (epic
  muDemocracy.org#224, story #225; srs-web#328). An essay is a container; each paragraph a
  record shown as a block. Presentation only: every read/write goes through srs-client via
  essay-document.ts, and the engine validates every move. Agent (MCP) writes arrive as a
  `documentRevision` bump and re-render the view. Fold state is localStorage; hidden
  paragraphs live in the document-state record.
-->
<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from "svelte";
  import type { Snippet } from "svelte";
  import { copyHtml, copyText } from "$lib/clipboard.js";
  import { attendTo, leave } from "$lib/attention.js";
  import { attachedBytes, attachmentPolicy, getRecord, repositoryId } from "$lib/srs-client.js";
  import type { AgentWriteGuard, SrsRepository } from "$lib/srs-client.js";
  import AgentFeed from "$lib/components/AgentFeed.svelte";
  import Count from "$lib/components/Count.svelte";
  import MemberFields from "$lib/components/MemberFields.svelte";
  import type { DocumentKind } from "$lib/document-kinds.js";
  import EssayReader from "$lib/components/EssayReader.svelte";
  import ImageParagraph from "$lib/components/ImageParagraph.svelte";
  import ImageParagraphEditor from "$lib/components/ImageParagraphEditor.svelte";
  import { type ImageFields, imageRefusal } from "./image-paragraph.js";
  import AgentPresence from "$lib/components/AgentPresence.svelte";
  import { verb } from "$lib/agent-activity.js";
  import { relativeTime } from "$lib/relative-time.js";
  import type { AgentPanelCtx, AgentStatus } from "$lib/agent-activity.js";
  import PinnedPane from "$lib/components/PinnedPane.svelte";
  import AnnotationMargin from "$lib/components/AnnotationMargin.svelte";
  import Block from "$lib/components/Block.svelte";
  import BlockStack from "$lib/components/BlockStack.svelte";
  import type { DropTarget } from "$lib/components/BlockStack.svelte";
  import CommentThread from "$lib/components/CommentThread.svelte";
  import BinTray from "$lib/components/BinTray.svelte";
  import NotesTray from "$lib/components/NotesTray.svelte";
  import ReferencesTray from "$lib/components/ReferencesTray.svelte";
  import DraftTray from "$lib/components/DraftTray.svelte";
  import Panel from "$lib/components/Panel.svelte";
  import DomainMap from "$lib/components/DomainMap.svelte";
  import EssayBrowser from "$lib/components/EssayBrowser.svelte";
  import LayersPanel from "$lib/components/LayersPanel.svelte";
  import type { DragPayload, KeyMove } from "$lib/components/dnd.js";
  import Button from "$lib/components/Button.svelte";
  import InlineText from "$lib/components/InlineText.svelte";
  import MarkdownText, { openAtStart } from "$lib/components/MarkdownText.svelte";
  import { editMode, setEditMode } from "./edit-mode.js";
  import MarkdownHelp from "$lib/components/MarkdownHelp.svelte";
  import HelpDialog from "$lib/components/HelpDialog.svelte";
  import { helpDismissed, helpFor, setHelpDismissed, type HelpItem } from "$lib/help/help.js";
  import { provideAgentBrief } from "$lib/help/agent-brief.js";
  import AppShell from "$lib/components/AppShell.svelte";
  import Inspector from "$lib/components/Inspector.svelte";
  import InspectorTrigger from "$lib/components/InspectorTrigger.svelte";
  import Main from "$lib/components/Main.svelte";
  import Toolbar from "$lib/components/Toolbar.svelte";
  import UnsavedStatus from "$lib/components/UnsavedStatus.svelte";
  import { ShellState } from "$lib/shell-context.svelte.js";
  import ArrowLeft from "@lucide/svelte/icons/arrow-left";
  import LinkIcon from "@lucide/svelte/icons/link";
  import Notice from "$lib/components/Notice.svelte";
  import { notify } from "$lib/notices.svelte.js";
  import { asUrls, checkFiles, takeFiles } from "$lib/components/attach-check.js";
  import type { AttachFile } from "$lib/components/attach-check.js";
  import { downloadAttachment } from "$lib/attachment-download.js";
  import Input from "$lib/components/Input.svelte";
  import DocumentPicker from "$lib/components/DocumentPicker.svelte";
  import { NARROW } from "$lib/breakpoints";
  import { currentActor, onActorChange, saveLocalName } from "$lib/actor.js";
  import {
    addImageParagraph,
    addParagraph,
    addContextDocuments,
    addReferences,
    binParagraph,
    copyEssay,
    deleteForever,
    listEssays,
    makeLocalCopy,
    loadEssay,
    moveEntry,
    newEssay,
    setBody,
    setMemberField,
    setEssayPurpose,
    setEssayTitle,
    agentHandoff,
    shiftEntry,
    removeAttachment,
    linkReference,
    findExistingReferences,
    addExistingReference,
    quoteToParagraph,
    attachedPreviews,
    binReference,
    repoBytes,
    setHidden,
    removeImage,
    replaceImage,
    setImage,
    setTitle,
    transfer,
  } from "./essay-document.js";
  import { attachmentBytes, essayHtml, essayMarkdown, essayReading, essayReferences, essaySnapshot, essayWriteGuard } from "./essay-document.js";
  import { downloadText, triggerDownload } from "$lib/governance/decision-export-utils.js";
  import type { EssayModel, EssaySummary } from "./essay-document.js";
  import { browseEssays } from "./essay-browse.js";
  import { locatorFor } from "./quote.js";
  import { domainMap, listBoundaries, setBoundary } from "./essay-domain.js";
  import { formatAddress, parseAddress, pushAddress } from "$lib/address.js";
  import { HEADER_GROUPS, headerActions } from "./header-actions.js";
  import { EssayHistory, snapshotEssay } from "./essay-history.js";
  import { canShow, isShown, setOpen, summary, toggle, toggleAll } from "./thread-visibility.js";
  import { addComment, verdictTotals } from "$lib/comments.js";
  import type { ContentKind } from "$lib/comments.js";
  import { respond } from "$lib/link-proposals.js";
  import type { ResponseKind } from "$lib/link-proposals.js";
  import { annotationsFor } from "$lib/annotations.js";
  import type { Annotation } from "$lib/annotations.js";
  import { openingWords, referenceContent, referencePreview } from "./reference-content.js";
  import { essaySource } from "./annotation-source.js";
  import { essayCounts, hiddenByAncestor, outsideRun, paragraphNumbers, plainText, visibleEntries } from "./essay-model.js";

  let {
    repo,
    repoName,
    documentTitle = repoName,
    readOnlyReason = null,
    readOnly = false,
    onExport,
    onSave,
    onSaveCopy,
    saving = false,
    documentDirty = false,
    documentRevision = 0,
    onOpenAnother,
    onOpenExplorer,
    onAgentWriteGuard,
    agentPanel,
    agentStatus,
    onOpenPackages,
    onOpenMerge,
    kind,
  }: {
    /** A document kind (ADR-033) this shell edits instead of essays; absent = essays. */
    kind?: DocumentKind;
    // Common EditorShellProps this shell does not use (kept so every shell takes one prop set).
    documentProvider?: string;
    onOpenAgents?: () => void;
    onOpenPackages?: () => void;
    onOpenMerge?: () => void;
    onExportSrsj?: () => void;
    /** Set when the repository was opened read-only: no repair writes on load. */
    readOnlyReason?: string | null;
    /** The document is read-only (opened from a link, srs-web#699): the reader view, no new/copy, Save a copy… */
    readOnly?: boolean;
    repo: SrsRepository;
    repoName: string;
    /** The Toolbar's displayed title (srs-web#480) — see EditorShellProps. */
    documentTitle?: string;
    onExport: () => void;
    onSave?: () => void;
    /** Present only on a read-only document (srs-web#699). */
    onSaveCopy?: () => void;
    saving?: boolean;
    documentDirty?: boolean;
    /** Bumped by App on every in-place mutation, including MCP/agent writes. */
    documentRevision?: number;
    onOpenAnother: () => void;
    onOpenExplorer?: () => void;
    onAgentWriteGuard?: (guard: AgentWriteGuard | null, replacing?: AgentWriteGuard) => void;
    agentPanel?: Snippet<[AgentPanelCtx?]>;
    /** Connected count, per-agent status and the agent write feed (App; registry.ts). */
    agentStatus?: AgentStatus;
  } = $props();

  let essays = $state<EssaySummary[]>([]);
  let essayId = $state<string | null>(null);
  let model = $state<EssayModel | null>(null);
  let error = $state<string | null>(null);
  /** Who the session writes as (login or saved name); follows actor changes. */
  let actor = $state(currentActor());
  const hasActor = $derived(actor !== null);
  onDestroy(onActorChange(() => (actor = currentActor())));
  /** No unattributed writes (srs-web#618): without an actor the page is read-only until a name is given. */
  const needsName = $derived(!hasActor);
  let writerName = $state("");
  function saveWriterName(e?: Event) {
    e?.preventDefault();
    if (!saveLocalName(writerName)) {
      if (writerName.trim()) error = "Could not remember your name in this browser.";
      return;
    }
    writerName = "";
    error = null;
  }

  const pinKey = (id: string) => `essay.pins.${id}`;
  const foldKey = (id: string) => `srs-web.essay-fold.${id}`;
  let folded = $state<Set<string>>(new Set());

  const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

  function loadViewState(id: string) {
    try {
      folded = new Set(JSON.parse(localStorage.getItem(foldKey(id)) ?? "[]"));
    } catch {
      folded = new Set();
    }
    try {
      const ids = JSON.parse(localStorage.getItem(pinKey(id)) ?? "[]");
      pinnedIds = Array.isArray(ids) ? ids.filter((x) => typeof x === "string") : [];
    } catch {
      pinnedIds = [];
    }
  }

  let lastGuard: AgentWriteGuard | undefined;

  function reload(): void {
    try {
      essays = listEssays(repo, kind?.anchorTypeId);
      if (!essayId || !essays.some((e) => e.id === essayId)) {
        essayId = essays[0]?.id ?? null;
        if (essayId) loadViewState(essayId);
      }
      model = essayId ? loadEssay(repo, essayId, { repair: !readOnlyReason, kind }) : null;
      error = null;
      if (model?.repairError)
        notify({ kind: "error", key: "essay-repair", text: `Could not set up this essay's containers: ${model.repairError}` });
    } catch (e) {
      error = msg(e);
    }
    const prev = lastGuard;
    lastGuard = model ? essayWriteGuard(model) : undefined;
    onAgentWriteGuard?.(lastGuard ?? null, lastGuard ? undefined : prev);
  }

  onDestroy(() => onAgentWriteGuard?.(null, lastGuard));

  // Re-render whenever the repository is mutated in place (own edits and MCP writes alike).
  $effect(() => {
    documentRevision;
    untrack(reload);
  });

  /** The writer's undo history (srs-web#570): one per essay, for this browser session. */
  const histories = new Map<string, EssayHistory>();
  const history = (): EssayHistory | undefined => {
    if (!essayId) return undefined;
    const h = histories.get(essayId) ?? new EssayHistory();
    histories.set(essayId, h);
    return h;
  };
  /** The essay's own state now; null when there is no essay (or no engine to read it from). */
  function snapshot() {
    const m = model;
    if (!m) return null;
    try {
      return snapshotEssay(repo, { essayId: m.essayId, containerId: m.containerId, stateId: m.stateId });
    } catch {
      return null;
    }
  }
  /** Ctrl-Z / Ctrl-Shift-Z: write the previous (or next) state back as a normal edit. */
  async function stepHistory(redo: boolean): Promise<void> {
    const h = history();
    // An untyped paragraph editor shows external changes only once blurred: leave it first.
    const active = document.activeElement as HTMLElement | null;
    if (active?.isContentEditable) active.blur();
    try {
      if (redo ? h?.redo(repo) : h?.undo(repo)) await tick();
    } catch (e) {
      error = msg(e);
    }
  }

  /**
   * Run a mutation and keep keyboard focus where the writer was. No reload here: the write
   * bumps `documentRevision` (observeWrites, a microtask queued before `tick()` flushes), and
   * the effect above is the one reload. Reloading here too doubled the cost of every commit.
   */
  async function run(fn: () => string | void): Promise<void> {
    const key = (document.activeElement as HTMLElement | null)?.dataset?.focusKey;
    const before = snapshot();
    try {
      const focusKey = fn() ?? key;
      const after = before && snapshot();
      if (before && after) history()?.push(before, after);
      await tick();
      if (focusKey) document.querySelector<HTMLElement>(`[data-focus-key="${focusKey}"]`)?.focus();
    } catch (e) {
      error = msg(e);
    }
  }

  /** Pinned attachment ids (relation ids). Derived against the model, so a removed one drops out. */
  let pinnedIds = $state<string[]>([]);
  /** Per browser, not document-state (owner ruling, srs-web#406). */
  function setPins(ids: string[]) {
    pinnedIds = ids;
    if (!essayId) return;
    try {
      localStorage.setItem(pinKey(essayId), JSON.stringify(ids));
    } catch {
      /* storage blocked or full: pins stay for this session only */
    }
  }
  const togglePin = (id: string) =>
    openedDomain.some((o) => o.id === id)
      ? (openedDomain = openedDomain.filter((o) => o.id !== id))
      : setPins(pinnedIds.includes(id) ? pinnedIds.filter((x) => x !== id) : [...pinnedIds, id]);
  // Drop pins whose attachment no longer exists, silently.
  $effect(() => {
    if (!model) return;
    const live = new Set([
      ...Object.values(model.attachments).flat().map((a) => a.id),
      ...model.references.map((r) => r.id),
      ...model.notes.map((n) => n.id),
    ]);
    const kept = untrack(() => pinnedIds).filter((id) => live.has(id));
    if (kept.length !== untrack(() => pinnedIds).length) untrack(() => setPins(kept));
  });
  /** The essay's domain (srs-web#571): recomputed with the model, which reloads on every write. */
  const domain = $derived(model ? domainMap(repo, model.essayId) : null);
  const boundaries = $derived(model ? listBoundaries(repo) : []);
  /** Every essay by domain and family (srs-web#623): recomputed with the model, which reloads on every write. */
  const browsed = $derived(model && essays.length > 1 ? browseEssays(repo, kind?.anchorTypeId) : []);
  /** The picker's options: grouped by domain once any essay has one (srs-web#785), else the plain list. */
  const essayOptions = $derived(
    browsed.some((g) => g.boundaryId)
      ? browsed.flatMap((g) => g.essays.map((e) => ({ id: e.id, title: e.title, group: g.label })))
      : essays,
  );
  function openEssay(id: string) {
    essayId = id;
    zoomId = null;
    loadViewState(id);
    reload();
    push();
  }
  /** Domain records opened into the pinned pane (this session only; they are not attachments). */
  let openedDomain = $state<{ id: string; title: string; kind: string; text: string }[]>([]);
  function openDomainRecord(id: string) {
    reveal = { id };
    if (openedDomain.some((o) => o.id === id)) return;
    const r = getRecord(repo, id);
    if (!r) return;
    const text = Object.values(r.fieldValues)
      .filter((v): v is string => typeof v === "string")
      .join("\n\n");
    openedDomain = [...openedDomain, { id, title: r.displayLabel || id, kind: r.typeName ?? "record", text }];
  }
  const chooseBoundary = (id: string | null) => {
    try {
      setBoundary(repo, model!.essayId, id);
      openedDomain = [];
      reload();
    } catch (e) {
      error = msg(e);
    }
  };
  /** Quote a passage selected in a pinned reference to a paragraph (srs-web#525). */
  const quote = (itemId: string, text: string, paragraphId: string) => {
    const item = pinned.find((p) => p.id === itemId);
    if (!model || !item) return;
    // A quotation opened with its source: words chosen in the source quote the source, not the quotation.
    const src = "source" in item && item.source?.text.includes(text.trim()) ? item.source : null;
    run(() => {
      quoteToParagraph(repo, model!, {
        sourceId: src ? src.id : itemId,
        paragraphId,
        text,
        sourceTitle: src ? src.title : item.title,
        locator: locatorFor(src ? src.text : item.text, text),
      });
    });
  };
  /** References pinned from the tray (by instance id, linked or not), then pinned margin attachments. */
  const pinnedRefs = $derived((model?.references ?? []).filter((r) => pinnedIds.includes(r.id)));
  const readReference = (id: string) => referenceContent(repo, model?.references ?? [], id);
  const pinnedNotes = $derived((model?.notes ?? []).filter((n) => pinnedIds.includes(n.id)));
  const pinned = $derived([
    ...pinnedRefs.map((r) => ({
      id: r.id,
      kind: r.typeName,
      relation: r.kind || undefined,
      title: r.label,
      ...readReference(r.id),
      href: r.url || undefined,
      removable: false,
    })),
    ...pinnedNotes.map((n) => ({ id: n.id, kind: "note", title: n.title, text: n.text, removable: false })),
    ...openedDomain.map((o) => ({ id: o.id, kind: o.kind, title: o.title, text: o.text, removable: false })),
    ...Object.values(model?.attachments ?? {})
      .flat()
      .filter((a) => pinnedIds.includes(a.id) && !pinnedRefs.some((r) => r.id === a.neighbourId))
      .map((a) => {
        const q = a.neighbourType === "quotation" ? readReference(a.neighbourId) : undefined;
        return { id: a.id, kind: a.neighbourType, relation: a.relationLabel, title: a.label, text: q?.text || a.text, source: q?.source };
      }),
  ]);
  /** The frame's state: Wide is the one setter (`ShellState.toggleWide`, saved through `wide.ts`); `data-margin` on `.app` carries it. */
  const shell = new ShellState({ wideEnabled: true });
  const marginVariant = $derived(shell.wide ? "expanded" : "compact");
  /** Inspector-trigger badge: agent writes newer than the last time the drawer was open (agent-activity.ts; no new data source). */
  // null until the first status arrives: history that arrives after mount is seeded as seen, not counted as new.
  let seenSeq = $state<number | null>(untrack(() => (agentStatus ? (agentStatus.writes[0]?.seq ?? 0) : null)));
  $effect.pre(() => {
    if (seenSeq === null && agentStatus) seenSeq = agentStatus.writes[0]?.seq ?? 0;
  });
  const unseen = $derived(seenSeq === null ? 0 : (agentStatus?.writes.filter((w) => w.seq > seenSeq!).length ?? 0));
  $effect(() => {
    shell.inspectorBadge = shell.inspectorOpen ? 0 : unseen;
  });
  $effect(() => {
    if (shell.inspectorOpen) seenSeq = agentStatus?.writes[0]?.seq ?? seenSeq;
  });
  /** Margin clicks: the one kind -> action mapping (the model says what, the margin how it looks). */
  function openAnnotation(a: Annotation, paragraphId: string) {
    if (a.kind === "comments") openThreads = toggle(openThreads, paragraphId);
    else if (a.kind === "attachment") togglePin(a.key);
    else if (a.kind === "shared") void run(() => makeLocalCopy(repo, model!, paragraphId));
    else if (a.targetId)
      document.querySelector<HTMLElement>(`[data-focus-key="body:${a.targetId}"]`)?.focus();
  }

  const hidden = $derived(new Set(model?.hidden ?? []));
  const inherited = $derived(hiddenByAncestor(model?.entries ?? [], hidden));
  /** UI-only: the opened threads (rules in thread-visibility.ts) and the zoomed paragraph. */
  let openThreads = $state<Set<string>>(new Set());
  let zoomId = $state<string | null>(null);
  /** Close from the thread's own control: the same toggle as the badge, then focus returns to the badge. */
  function closeThread(id: string) {
    openThreads = setOpen(openThreads, id, false);
    void tick().then(() =>
      document.querySelector<HTMLElement>(`[data-block-id="${id}"] [data-testid="comment-badge"]`)?.focus(),
    );
  }
  /** Main-body counts (hidden paragraphs included; draft and bin are not entries). */
  // ponytail: re-renders every body on each reload; cache by body if long essays feel slow.
  const counts = $derived(essayCounts(model?.entries ?? [], (id) => plainText(model?.paragraphs[id]?.body ?? "")));
  const showThread = (id: string) => isShown(openThreads, id, hidden, inherited);
  const numbers = $derived(paragraphNumbers(model?.entries ?? []));
  const allItems = $derived((model?.entries ?? []).map((e) => ({ id: e.instanceId, depth: e.depth })));
  /** Zoomed: the paragraph and its subtree (the entries after it that are deeper). */
  const items = $derived.by(() => {
    const at = zoomId ? allItems.findIndex((i) => i.id === zoomId) : -1;
    if (at < 0) return allItems;
    const rest = allItems.slice(at + 1);
    const end = rest.findIndex((i) => i.depth <= allItems[at].depth);
    return [allItems[at], ...(end < 0 ? rest : rest.slice(0, end))];
  });
  const essayDrop = (drag: string, target: string) => outsideRun(model?.entries ?? [], drag, target);
  const draftDrop = (drag: string, target: string) => outsideRun(model?.draftEntries ?? [], drag, target);
  const label = (id: string) => model?.paragraphs[id]?.title || model?.paragraphs[id]?.body.slice(0, 40) || model?.paragraphs[id]?.image?.alt || "untitled";
  const layers = $derived(
    visibleEntries(model?.entries ?? [], folded).map((e) => ({
      id: e.instanceId,
      depth: e.depth,
      label: label(e.instanceId),
      number: numbers.get(e.instanceId),
      hidden: hidden.has(e.instanceId),
      inherited: inherited.has(e.instanceId),
      hasChildren: e.hasChildren,
      folded: folded.has(e.instanceId),
    })),
  );
  const binItems = $derived(
    (model?.binEntries ?? []).map((e) => ({ id: e.instanceId, label: label(e.instanceId) })),
  );
  /** The opening of each attached file, for references whose record holds no text of its own. */
  const attachedOpenings = $derived(
    attachedPreviews(repo, (model?.references ?? []).filter((r) => !r.quote && !r.text).map((r) => r.id)),
  );
  /** How a paragraph's links to a reference read ("evidences"). */
  const relationsTo = (paragraphId: string, referenceId: string) =>
    [...new Set((model?.attachments[paragraphId] ?? []).filter((a) => a.neighbourId === referenceId).map((a) => a.relationLabel))].join(", ");
  const noteItems = $derived((model?.notes ?? []).map((n) => ({ ...n, preview: openingWords(n.text) })));
  const referenceItems = $derived(
    (model?.references ?? []).map((r) => ({
      id: r.id,
      label: r.label,
      type: r.typeName,
      kind: r.kind,
      url: r.url,
      ...(r.sourceId ? { sourceId: r.sourceId } : {}),
      context: r.context,
      ...(r.foundBy ? { foundBy: r.foundBy.name || r.foundBy.id } : {}),
      ...(r.verdict ? { verdict: r.verdict } : {}),
      preview: referencePreview(r, attachedOpenings.get(r.id)),
      paragraphs: r.paragraphIds.map((id) => ({ id, label: label(id), relation: relationsTo(id, r.id) })),
    })),
  );
  /** What a reference can be linked to: the text's paragraphs, then the draft area's (points not in the essay yet, #626). */
  const paragraphChoices = $derived([
    ...(model?.entries ?? []).map((e) => ({ id: e.instanceId, label: label(e.instanceId) })),
    // An agent moving a paragraph can leave it in both for a while: the text wins, and no id appears twice.
    ...(model?.draftEntries ?? [])
      .filter((d) => !model?.entries.some((e) => e.instanceId === d.instanceId))
      .map((e) => ({ id: e.instanceId, label: label(e.instanceId), draft: true })),
  ]);
  /** The pinned item to bring into view; a new object each time, so asking again works. */
  let reveal = $state.raw<{ id: string } | null>(null);
  /** Pin a reference or note by its own id, linked to a paragraph or not (#499), and show where it went. */
  function pinReference(id: string) {
    if (!pinnedIds.includes(id)) togglePin(id);
    reveal = { id };
  }
  /** The repository's size against the browser budget: the tray's meter, a warning only. */
  const usedBytes = $derived(model ? repoBytes(repo) : 0);
  /** What gates an attachment: the repository's policy and the bytes it counts (owner ruling, srs-web#234). */
  const policy = $derived(model ? attachmentPolicy(repo) : undefined);
  const attached = $derived(model ? attachedBytes(repo) : 0);
  /** The page background takes drops into the pool only when the essay has a pool. */
  const poolDrop = $derived(!!model?.referencesContainerId);
  const dropKinds = (e: DragEvent) =>
    e.dataTransfer?.types.includes("Files") || e.dataTransfer?.types.includes("text/uri-list");
  /** Files or URLs into the references pool; with a paragraph also linked to it (`evidences`). */
  const addRefs = (refs: { files?: AttachFile[]; urls?: string[] }, paragraphId?: string) =>
    run(() => void addReferences(repo, model!, refs, paragraphId));
  const addContext = (docs: Parameters<typeof addContextDocuments>[2]) =>
    run(() => void addContextDocuments(repo, model!, docs));
  const warnRejected = (rejected: { name: string; reason: string }[]) =>
    rejected.length &&
    notify({
      kind: "warning",
      key: "attach-rejected",
      text: rejected.map((r) => `${r.name}: ${r.reason}`).join("; "),
      testid: "attach-rejected",
    });
  /** The paragraph's ⋯ Attach file…: the same policy check as a drop, then the pool. */
  async function attach(paragraphId: string, files: AttachFile[]) {
    const { accepted, rejected } = checkFiles(files.map((f) => ({ ...f, size: f.bytes.length })), policy, attached);
    warnRejected(rejected);
    if (accepted.length) await addRefs({ files: accepted }, paragraphId);
  }
  /** Files dropped on a paragraph (or, with no id, on the page): checked before they are read, rejections as a warning toast. */
  async function dropFiles(paragraphId: string | undefined, files: File[]) {
    const { accepted, rejected } = await takeFiles(files, policy, attached);
    warnRejected(rejected);
    if (accepted.length) await addRefs({ files: accepted }, paragraphId);
  }
  function downloadFile(a: Annotation) {
    try {
      downloadAttachment(repo, a.documentId!, a.label);
    } catch (e) {
      notify({
        kind: "warning",
        key: "download-unavailable",
        text: `Could not download ${a.label}: ${msg(e)}`,
        testid: "download-unavailable",
      });
    }
  }
    /** Bin a reference; its paragraph links cannot come back with undo, so ask first when it has any. */
  function dropReference(id: string) {
    const ref = model?.references.find((r) => r.id === id);
    const n = ref?.paragraphIds.length ?? 0;
    if (n && !confirm(`Bin "${ref?.label}"? Its links to ${n} paragraph${n === 1 ? "" : "s"} are removed, and undo cannot bring them back.`)) return;
    void run(() => binReference(repo, model!, id));
  }
  const findExisting = (text: string) => findExistingReferences(repo, model!, text);
  const addExisting = (id: string) => run(() => addExistingReference(repo, model!, id, hasActor));
  const draftItems = $derived(
    (model?.draftEntries ?? []).map((e) => ({ id: e.instanceId, label: label(e.instanceId), body: model?.paragraphs[e.instanceId]?.body })),
  );

  function comment(paragraphId: string, text: string, name?: string, kind?: ContentKind) {
    if (name) {
      if (!saveLocalName(name)) return void (error = "Could not remember your name in this browser.");
    }
    openThreads = setOpen(openThreads, paragraphId, true);
    void run(() => addComment(repo, paragraphId, text, model?.commentsContainerId, kind));
  }

  /** Settle or reopen a task, or give or clear a thumb: the writer's own response comment (ruling ff946eb1, srs-web#591, #592). */
  function settle(commentId: string, kind: ResponseKind, text?: string) {
    void run(() => respond(repo, commentId, kind, text, model?.commentsContainerId));
  }

  let draftOpen = $state(true);
  /** Focus a paragraph (agent feed, deep link, reference chip); leave zoom first when it is hidden by it.
   *  One in the draft area is focused there, its panel opened. */
  async function focusParagraph(id: string, key = "body"): Promise<void> {
    if (model?.draftEntries.some((e) => e.instanceId === id)) draftOpen = true;
    else if (zoomId && !items.some((i) => i.id === id)) setZoom(null);
    await tick();
    const el = document.querySelector<HTMLElement>(`[data-focus-key="${key}:${id}"]`);
    el?.focus();
    el?.scrollIntoView?.({ block: "center" });
  }

  /** A paragraph of this essay with its body showing: the only entries of the changes list a click can focus. */
  const canFocusParagraph = (id: string): boolean =>
    !!model?.entries.some((e) => e.instanceId === id) && !hidden.has(id) && !inherited.has(id);

  /** Arrow past the first/last line: the nearest paragraph with a body editor (not hidden), in zoomed order. */
  function navigate(id: string, dir: "prev" | "next") {
    const at = items.findIndex((i) => i.id === id);
    const rest = dir === "next" ? items.slice(at + 1) : items.slice(0, at).reverse();
    const to = rest.find((i) => !hidden.has(i.id) && !inherited.has(i.id));
    if (!to) return;
    // Opening leaves the caret at the end; going down wants the start.
    if (dir === "next") openAtStart(`body:${to.id}`);
    void focusParagraph(to.id);
  }

  /**
   * Addresses (address.ts): zoom and essay switches push the hash; applying an address from the
   * URL never pushes (the hash already equals the state, so `push` is a no-op).
   */
  let notice = $state<string | null>(null);
  let linkFallback = $state<string | null>(null);
  const push = () => pushAddress({ essayId: essayId ?? undefined, zoomId: zoomId ?? undefined });
  function setZoom(id: string | null) {
    zoomId = id;
    if (id) openThreads = setOpen(openThreads, id, true);
    push();
  }
  function applyAddress() {
    const a = parseAddress(location.hash);
    notice = null;
    if (a.essayId && a.essayId !== essayId) {
      if (essays.some((e) => e.id === a.essayId)) {
        essayId = a.essayId;
        loadViewState(essayId);
        reload();
      } else notice = "That link points to an essay that is not here; showing the current one.";
    }
    if (readOnly) return; // the reader shows the whole essay: no zoom, threads or focus
    const want = a.zoomId ?? a.paragraphId;
    if (want && !allItems.some((i) => i.id === want)) notice ??= "That paragraph is no longer here; showing the whole document.";
    zoomId = a.zoomId && allItems.some((i) => i.id === a.zoomId) ? a.zoomId : null;
    if (zoomId) openThreads = setOpen(openThreads, zoomId, true);
    if (a.paragraphId && !zoomId && allItems.some((i) => i.id === a.paragraphId)) void focusParagraph(a.paragraphId, "handle");
  }
  onMount(() => applyAddress());

  async function copyLink(id: string, zoom = false) {
    const url = location.origin + location.pathname + location.search +
      formatAddress({ essayId: essayId ?? undefined, [zoom ? "zoomId" : "paragraphId"]: id });
    if (await copyText(url)) {
      linkFallback = null;
      notify({ kind: "success", key: "copy-link", text: "Link copied", testid: "address-notice" });
    } else {
      linkFallback = url;
    }
  }

  function exportMarkdown() {
    try {
      downloadText(essayMarkdown(repo, model!), "text/markdown", `${model!.title}.md`);
      notify({ kind: "success", key: "export", text: "Exported" });
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }

  async function copyEssayAs(html: boolean) {
    try {
      const md = essayMarkdown(repo, model!);
      // HTML from the reading view, so the pasted essay keeps its images (srs-web#766); markdown stays text.
      const ok = html
        ? await copyHtml(essayHtml(essayReading(model!), (d) => attachmentBytes(repo, d)), md)
        : await copyText(md);
      if (ok) error = null;
      if (ok) notify({ kind: "success", key: "copy-essay", text: html ? "Copied as HTML" : "Copied as markdown" });
      else error = "Could not copy to the clipboard.";
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }

  /** Export references (srs-web#278): the material the essay refers to, as markdown, from the essay container. */
  function exportReferences() {
    try {
      downloadText(essayReferences(repo, model!), "text/markdown", `${model!.title} (references).md`);
      notify({ kind: "success", key: "export", text: "References exported" });
    } catch (e) {
      error = msg(e);
    } finally {
      reload();
    }
  }

  /** Export snapshot (srs-web#417): the core's slice of the essay container (which declares the whole essay, srs-web#634) as a `.srs`. */
  function exportSnapshot() {
    try {
      const { bytes } = essaySnapshot(repo, model!);
      triggerDownload(new Blob([bytes], { type: "application/zip" }), `${model!.title} (snapshot).srs`);
      notify({ kind: "success", key: "export", text: "Snapshot exported" });
    } catch (e) {
      error = msg(e);
    } finally {
      reload();
    }
  }

  /** The agent handoff (srs-web#411): the whole essay, or `focusId` as the paragraph to look at. */
  function handoff(focusId?: string): string | undefined {
    const m = model;
    if (!m) return undefined;
    return agentHandoff({
      repositoryId: repositoryId(repo),
      essay: { id: m.essayId, title: m.title },
      containerId: m.containerId,
      purpose: m.purpose,
      stateId: m.stateId,
      draftContainerId: m.draftContainerId,
      binContainerId: m.binContainerId,
      commentsContainerId: m.commentsContainerId,
      referencesContainerId: m.referencesContainerId,
      notesContainerId: m.notesContainerId,
      bundleContainerId: m.bundleContainerId,
      policy: m.policy,
      focus: focusId ? { id: focusId, title: m.paragraphs[focusId] ? label(focusId) : "untitled", number: numbers.get(focusId) } : undefined,
    });
  }
  // The same rules close every agent's start page (ui_help, srs-web#674), so an agent needs no copy.
  $effect(() => provideAgentBrief(() => handoff()));

  /** Copy the agent handoff: the whole essay, or `focusId` as the paragraph to look at. */
  async function copyForAgent(focusId?: string) {
    const text = handoff(focusId);
    if (!text) return;
    if (await copyText(text)) {
      linkFallback = null;
      notify({ kind: "success", key: "copy-agent", text: "Copied for agent", testid: "address-notice" });
    } else {
      error = "Could not copy to the clipboard.";
    }
  }

  /** One clock for every relative time in the Agents panel. */
  let now = $state(Date.now());
  const clock = setInterval(() => (now = Date.now()), 15000);
  onDestroy(() => clearInterval(clock));
  const paragraphLabel = (id: string) => (model?.paragraphs[id] ? label(id) : undefined);
  const totals = $derived(verdictTotals(model?.comments ?? {}));
  const panelCtx: AgentPanelCtx = {
    verdicts: (agentId) => totals[agentId] ?? { up: 0, down: 0 },
    lastActivity(agentId) {
      const w = agentStatus?.writes.find((x) => x.agentId === agentId);
      if (!w) return "No activity yet";
      const l = w.instanceId ? paragraphLabel(w.instanceId) : undefined;
      return `${l === undefined ? verb(w) : `${verb(w)} ¶ ${l}`} · ${relativeTime(w.at, now)}`;
    },
  };

  // Live highlight (CSS only, agent-activity.css): paragraphs an agent just wrote flash once.
  // Only writes newer than the last one handled, so a re-render or a mount never replays old ones.
  let liveSeen = Date.now();
  const liveTimers = new Set<ReturnType<typeof setTimeout>>();
  onDestroy(() => liveTimers.forEach(clearTimeout));
  $effect(() => {
    const fresh = (agentStatus?.writes ?? []).filter((w) => w.at > liveSeen && w.instanceId);
    if (!fresh.length) return;
    liveSeen = Math.max(...fresh.map((w) => w.at));
    // The paragraph re-renders on the revision bump that follows the write; flash after it.
    const t = setTimeout(() => {
      liveTimers.delete(t);
      for (const w of fresh) {
        const el = document.querySelector<HTMLElement>(`.block[data-block-id="${w.instanceId}"]`);
        if (!el) continue;
        el.classList.remove("is-live");
        void el.offsetWidth; // restart the animation on a repeat write
        el.classList.add("is-live");
        const off = setTimeout(() => (liveTimers.delete(off), el.classList.remove("is-live")), 2600);
        liveTimers.add(off);
      }
    }, 60);
    liveTimers.add(t);
  });

  /**
   * Image paragraphs (srs-web#765, on since srs-web#766): the new one being added below a
   * paragraph (its id), and the one being edited. Nothing is written until Save.
   */
  let imageDraftAfter = $state<string | null>(null);
  let imageEditing = $state<string | null>(null);
  async function openImageDraft(after: string) {
    imageEditing = null;
    imageDraftAfter = after;
    await tick();
    document.querySelector<HTMLElement>('[data-testid="image-drop"]')?.focus();
  }
  async function openImageEditor(id: string) {
    imageDraftAfter = null;
    imageEditing = id;
    await tick();
    document.querySelector<HTMLElement>('[data-testid="image-editor"] [data-testid="image-alt"]')?.focus();
  }
  async function closeImageEditor(focusId: string) {
    imageDraftAfter = imageEditing = null;
    await tick();
    document.querySelector<HTMLElement>(`[data-focus-key="body:${focusId}"]`)?.focus();
  }
  /**
   * Save a new image paragraph after `after`, or an edited one (`id`, its image replaced when `file`
   * is given, srs-web#791): one history step; the refusal, in plain words, or null.
   */
  async function saveImage(id: string | null, after: string, fields: ImageFields, file: AttachFile | null): Promise<string | null> {
    let refusal: string | null = null;
    await run(() => {
      try {
        if (id) {
          // The file first: a refused image leaves the alt text and layout unwritten too.
          if (file) replaceImage(repo, id, model!.paragraphs[id]?.image?.documentId ?? null, file);
          setImage(repo, id, fields);
        } else if (file) id = addImageParagraph(repo, model!, { id: after, zone: "after" }, fields, file);
        return id ? `body:${id}` : undefined;
      } catch (e) {
        refusal = imageRefusal(e);
      }
    });
    if (!refusal) imageDraftAfter = imageEditing = null;
    return refusal;
  }

  /** Take the image out of an image paragraph (srs-web#791): one history step; it keeps its id and shows its alt text. */
  async function removeParagraphImage(id: string, documentId: string): Promise<string | null> {
    let refusal: string | null = null;
    await run(() => {
      try {
        removeImage(repo, id, documentId);
        return `body:${id}`;
      } catch (e) {
        refusal = imageRefusal(e);
      }
    });
    if (!refusal) imageEditing = null;
    return refusal;
  }

  /** How paragraphs and the purpose edit: visual unless View > Edit as markdown is on (srs-web#752). */
  let paragraphMode = $state(editMode());
  function toggleMarkdown() {
    paragraphMode = paragraphMode === "source" ? "visual" : "source";
    setEditMode(paragraphMode);
    if (paragraphMode === "visual") helpOpen = false; // its menu entry is gone
  }

  const newParagraphAfter = (id: string, typeId?: string): string =>
    `body:${addParagraph(repo, model!, { id, zone: "after" }, "", typeId)}`;
  /** A kind member's menu: "Add <type> below" for each other type the kind holds (ADR-033). */
  const otherTypes = (p: { id: string; member?: { typeId: string } }) =>
    p.member && model!.memberTypes.length > 1
      ? model!.memberTypes
          .filter((t) => t.typeId !== p.member!.typeId)
          .map((t) => ({ key: t.typeId, name: t.name, run: () => run(() => newParagraphAfter(p.id, t.typeId)) }))
      : undefined;

  /** Ctrl-Enter mid-paragraph: one history step, caret at the start of the new half. False = not written. */
  async function splitParagraph(id: string, before: string, after: string): Promise<boolean> {
    let key = ""; // set only once both writes are done; run() swallows a throw
    await run(() => {
      setBody(repo, id, before, model!.paragraphs[id]?.member?.bodyField);
      key = `body:${addParagraph(repo, model!, { id, zone: "after" }, after)}`;
      openAtStart(key);
      return key;
    });
    return key !== "";
  }

  const SHIFT = { up: "up", down: "down", in: "indent", out: "outdent" } as const;
  function onKey(id: string, m: KeyMove) {
    void run(() => shiftEntry(repo, model!.containerId, id, SHIFT[m]));
  }

  function onDrop(to: "essay" | "draft", p: DragPayload, t: DropTarget) {
    const m = model;
    if (!m) return;
    const toId = to === "essay" ? m.containerId : m.draftContainerId;
    const fromId = p.from === "essay" ? m.containerId : m.draftContainerId;
    if (!toId || !fromId) return;
    void run(() => {
      if (p.from === to) moveEntry(repo, toId, p.id, t);
      else transfer(repo, fromId, toId, p.id, t);
    });
  }

  function putBack(id: string) {
    const m = model;
    if (!m?.draftContainerId) return;
    void run(() => transfer(repo, m.draftContainerId as string, m.containerId, id));
  }

  const toBin = (id: string) => run(() => binParagraph(repo, model!, id));
  const restore = (id: string) =>
    run(() => transfer(repo, model!.binContainerId!, model!.containerId, id));
  function forget(id: string) {
    if (confirm(`Delete "${label(id)}" permanently? This cannot be undone.`))
      void run(() => deleteForever(repo, model!, id)).then(() => history()?.clear()); // a deleted record cannot come back under its id
  }

  function toggleFold(id: string, on: boolean) {
    const next = new Set(folded);
    if (on) next.add(id);
    else next.delete(id);
    folded = next;
    try {
      if (essayId) localStorage.setItem(foldKey(essayId), JSON.stringify([...next]));
    } catch {}
  }

  /** New / copied document: select it (the revision-bump reload loads it) and take the same address path as switching. */
  function openNew(make: () => string) {
    void run(() => {
      essayId = make();
      zoomId = null;
      loadViewState(essayId);
    });
    push();
  }
  const createEssay = () => openNew(() => newEssay(repo, kind ? "Untitled" : "Untitled essay", kind?.anchorTypeId));
  /** A member's title field; a member with none keeps no title. */
  const writeTitle = (id: string, v: string) => {
    const m = model!.paragraphs[id]?.member;
    if (m && !m.titleField) return;
    setTitle(repo, id, v, m?.titleField ?? undefined);
  };
  const copyDocument = () => openNew(() => copyEssay(repo, model!));
  let agentsOpen = $state(true);
  /** A reader's page has no Agents panel until they ask for one (srs-web#716). */
  let agentsAsked = $state(false);
  const showAgents = $derived(!!agentPanel && (!readOnly || agentsAsked));
  /** No inspector column until there is something in it. A reader's only panels are the essay list and Agents. */
  const showRail = $derived(showAgents || (readOnly ? !!model && essays.length > 1 : !!model));
  /** Go > Agents…: open the inspector (a drawer when narrow), expand the Agents panel, focus its first control. */
  async function openAgents() {
    agentsAsked = true;
    shell.inspectorOpen = true;
    agentsOpen = true;
    await tick();
    requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-testid="agent-panel"] button, [data-testid="agent-panel"] input')?.focus());
  }
  let helpOpen = $state(false);
  // The essay editor's help (decision 9441693e, #642): once an essay is open for writing, until "Don't show
  // again", and from Go > Editor help…. Before the name gate (R6 on semanticops.com#49): the dialog is modal over it.
  const help: HelpItem[] = (() => {
    try {
      return helpFor("essay");
    } catch (e) {
      console.warn("Essay help is unavailable:", e); // a broken help repository: no help, never a broken shell
      return [];
    }
  })();
  let helpHidden = $state(helpDismissed("essay"));
  let guideOpen = $state(false);
  let guideOffered = false;
  $effect(() => {
    // offered once per shell, when an essay first shows for writing (not a read-only link, not an error)
    if (guideOffered || !model || readOnlyReason || !help.length) return;
    guideOffered = true;
    guideOpen = !helpHidden;
  });
  function closeGuide(dontShow: boolean) {
    setHelpDismissed("essay", dontShow);
    helpHidden = dontShow;
    guideOpen = false;
  }
  const helpId = "essay-md-help";
  let toolbarEl = $state<HTMLElement>();
  /** The paragraphs in view that can show a thread: the header Comments state is read over these. */
  const shownIds = $derived(items.map((i) => i.id).filter((id) => canShow(id, hidden, inherited)));
  const barActions = $derived(
    headerActions(
      {
        onnew: readOnly ? undefined : createEssay,
        onsavecopy: readOnly ? onSaveCopy : undefined,
        oncopy: model && !readOnly ? copyDocument : undefined,
        onhelp: () => { helpOpen = true; },
        oncomments: readOnly ? undefined : () => (openThreads = toggleAll(openThreads, shownIds)),
        onmarkdown: readOnly ? undefined : toggleMarkdown,
        onsave: onSave,
        onexport: onExport,
        onexportmd: model ? exportMarkdown : undefined,
        oncopymd: model ? () => copyEssayAs(false) : undefined,
        oncopyhtml: model ? () => copyEssayAs(true) : undefined,
        onsnapshot: model?.canSnapshot && !readOnly ? exportSnapshot : undefined,
        onreferences: model?.canSnapshot && !readOnly ? exportReferences : undefined,
        onexplorer: onOpenExplorer,
        onopenagents: agentPanel ? openAgents : undefined,
        oneditorhelp: help.length ? () => { guideOpen = true; } : undefined,
        onopenpackages: onOpenPackages,
        onopenmerge: onOpenMerge,
        onopenanother: onOpenAnother,
      },
      { shell, comments: summary(openThreads, shownIds), saving, dirty: documentDirty, markdown: paragraphMode === "source", help: { id: helpId, open: helpOpen } },
    ),
  );
</script>

<!-- Esc leaves zoom, except while typing (Esc there cancels the field's own edit). -->
<svelte:window
  onkeydown={(e) => {
    // Typing inside a paragraph keeps the browser's own text undo; the history takes over everywhere else.
    if (!readOnly && (e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "z" && !(e.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable]:not([data-pristine]), .image-editor")) {
      e.preventDefault();
      void stepHistory(e.shiftKey);
    }
    if (e.key === "Escape" && zoomId && !(e.target as HTMLElement | null)?.closest?.("input, textarea, [contenteditable]")) setZoom(null);
  }}
  onpopstate={applyAddress}
/>

{#snippet mainPane()}
    <Main>
  {#snippet bar()}
  <Toolbar
    title={model?.title ?? documentTitle}
    actions={barActions}
    groups={HEADER_GROUPS}
    bind:root={toolbarEl}
  >
    {#snippet titleSlot()}
      <span class="eyebrow">{repoName}</span>
      {#if essays.length > 1}
        <DocumentPicker
          label="Essay"
          options={essayOptions}
          currentId={essayId}
          storageKey={`srs-web:recent-essays:${repoName}`}
          onnew={readOnly ? undefined : createEssay}
          onselect={(id) => {
            essayId = id;
            zoomId = null;
            loadViewState(essayId);
            reload();
            push();
          }}
        />
      {/if}
    {/snippet}
    {#snippet trail()}<InspectorTrigger />{/snippet}
    {#snippet status()}
      {#if actor}
        <span data-testid="session-actor" title={actor.id.startsWith("local:") ? "Writing under a name saved in this browser only" : actor.id}>
          Writing as {actor.name ?? actor.id}{actor.id.startsWith("local:") ? " (this browser)" : ""}
        </span>
      {/if}
      {#if documentDirty}<UnsavedStatus onOpen={(id) => void focusParagraph(id)} canOpen={canFocusParagraph} />{/if}
    {/snippet}
  </Toolbar>
  {/snippet}
  <MarkdownHelp id={helpId} anchor={toolbarEl} bind:open={helpOpen} />
  {#if guideOpen}
    <HelpDialog
      items={help}
      title="Essay editor help"
      dontShow={helpHidden}
      featureActions={agentPanel ? { "shell.connect-ai": { label: "Open Agents", run: (d) => { closeGuide(d); void openAgents(); } } } : {}}
      onclose={closeGuide}
    />
  {/if}

  {#if notice}
    <Notice kind="info" testid="address-notice" onDismiss={() => (notice = null)}>{notice}</Notice>
  {/if}
  {#if linkFallback}
    <Notice kind="info">
      Copy this link: <Input readonly aria-label="Link" data-testid="link-fallback" value={linkFallback} onfocus={(e) => e.currentTarget.select()} />
    </Notice>
  {/if}
  {#if error}<Notice kind="error" testid="essay-error">{error}</Notice>{/if}
  {#if readOnly}
    <Notice kind="info" testid="read-only-note">{readOnlyReason}</Notice>
  {:else if needsName}
    <form class="essay-shell__name-gate" data-testid="name-gate" data-feature="essay.name-gate" onsubmit={saveWriterName}>
      <Notice kind="info">This essay is read-only until we know who is writing. Give your name, or sign in, to edit.</Notice>
      <Input aria-label="Your name" data-testid="name-gate-input" bind:value={writerName} />
      <Button variant="primary" type="submit" disabled={!writerName.trim()}>Start writing</Button>
    </form>
  {/if}


  <div class="workspace workspace--flush essay-shell">
  {#if !model}
    <div class="essay-shell__empty">
      <p>No essay in this repository yet.</p>
      {#if !readOnly}<Button variant="primary" onclick={createEssay}>New essay</Button>{/if}
    </div>
  {:else if readOnly}
    <EssayReader reading={essayReading(model)} imageBytes={(d) => attachmentBytes(repo, d)} />
  {:else}
      <!-- A file dropped past the paragraphs goes to the references pool, linked to nothing. -->
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <article
        class="essay-shell__page"
        aria-label={model.title}
        inert={needsName}
        onfocusin={readOnly || !model ? undefined : (e) => attendTo(repo, model!.containerId, e.target)}
        onfocusout={readOnly || !model ? undefined : (e) => leave(repo, e.relatedTarget)}
        ondragover={poolDrop ? (e) => dropKinds(e) && e.preventDefault() : undefined}
        ondrop={poolDrop
          ? (e) => {
              if (!dropKinds(e)) return;
              e.preventDefault();
              const urls = asUrls(e.dataTransfer?.getData("text/uri-list") ?? "");
              if (e.dataTransfer?.files.length) void dropFiles(undefined, Array.from(e.dataTransfer.files));
              else if (urls) void addRefs({ urls });
            }
          : undefined}
      >
        <InlineText
          as="h1"
          value={model.title}
          label="Essay title"
          oncommit={(v) => v.trim() && run(() => setEssayTitle(repo, model!, v.trim()))}
        />
        {#if model.purpose !== null}
          <div class="essay-shell__purpose">
            <MarkdownText
              value={model.purpose}
              base="purpose"
              label="Essay purpose"
              placeholder="Add a purpose: what this essay is for"
              focusKey="purpose"
              mode={paragraphMode}
              oncommit={(v) => run(() => setEssayPurpose(repo, model!.essayId, v))}
            />
          </div>
        {/if}
        <!-- Zoomed: the count of what is on screen (the zoomed paragraph and its run), not the essay. -->
        <div data-testid="essay-count">
          {#if zoomId}
            <Count class="essay-shell__count" label="Section" count={counts.subtotal.get(zoomId) ?? counts.own.get(zoomId) ?? counts.total} />
          {:else}
            <Count class="essay-shell__count" label="Essay" count={counts.total} />
          {/if}
        </div>
        {#if zoomId}
          <div class="essay-shell__zoombar">
            <Button variant="ghost" data-testid="zoom-exit" aria-label="Whole document" onclick={() => setZoom(null)}><ArrowLeft size={16} aria-hidden="true" /><span class="essay-shell__label"> Whole document</span></Button>
            <Button variant="ghost" data-testid="zoom-copy-link" aria-label="Copy link" onclick={() => copyLink(zoomId!, true)}><span class="essay-shell__narrow-icon" aria-hidden="true"><LinkIcon size={16} aria-hidden="true" /></span><span class="essay-shell__label">Copy link</span></Button>
          </div>
        {/if}
        {#if items.length === 0}
          <p class="essay-shell__hint">No paragraphs yet.</p>
          <Button variant="mono" data-testid="first-paragraph" data-feature="essay.paragraphs" onclick={() => run(() => `body:${addParagraph(repo, model!)}`)}>Add first {model!.newMember.name}</Button>
        {/if}
        <BlockStack {items} source="essay" label="Essay paragraphs" candrop={essayDrop} ondrop={(p, t) => onDrop("essay", p, t)} onfiles={dropFiles}>
          {#snippet row(item, handle)}
            {@const p = model!.paragraphs[item.id]}
            {#if p?.image}
              {@const image = p.image}
              {@const bytes = image.documentId ? attachmentBytes(repo, image.documentId) : null}
              {#snippet imageContent()}
                {#if imageEditing === p.id}
                  <ImageParagraphEditor id={`image-${p.id}`} initial={image} {bytes} {policy} attachedBytes={attached} onsave={(f, file) => saveImage(p.id, p.id, f, file)} onremove={image.documentId ? () => removeParagraphImage(p.id, image.documentId!) : undefined} oncancel={() => closeImageEditor(p.id)} />
                {:else}
                  <ImageParagraph alt={image.alt} caption={image.caption} size={image.size} align={image.align} {bytes} />
                {/if}
              {/snippet}
              <!-- An image paragraph is one block (srs-web#765): no text body, so nothing to split. -->
              <Block
                id={p.id}
                title={p.title}
                number={numbers.get(p.id)}
                hidden={hidden.has(p.id)}
                inherited={inherited.has(p.id)}
                {handle}
                content={imageContent}
                contentLabel={`Image: ${image.alt || "no alt text"}`}
                onedit={hidden.has(p.id) || inherited.has(p.id) ? undefined : () => openImageEditor(p.id)}
                onimage={() => openImageDraft(p.id)}
                onzoom={() => setZoom(p.id)}
                oncopylink={() => copyLink(p.id)}
                onbody={() => {}}
                ontitle={(v) => run(() => writeTitle(p.id, v))}
                onhide={(h) => run(() => setHidden(repo, model!, p.id, h))}
                onnew={() => run(() => newParagraphAfter(p.id))}
                onindent={(d) => onKey(p.id, d === 1 ? "in" : "out")}
                onmove={(dir) => onKey(p.id, dir)}
                onnavigate={(dir) => navigate(p.id, dir)}
                onpull={model!.draftContainerId
                  ? () => onDrop("draft", { id: p.id, from: "essay" }, { id: null, zone: "after" })
                  : undefined}
                ondelete={() => toBin(p.id)}
              />
            {:else if p?.unknown}
              {@const kindName = p.unknown}
              {#snippet unknownContent()}
                <p class="essay-shell__hint" data-testid="unknown-member">A {kindName}: this document's kind does not hold this type, so it is read-only here.</p>
              {/snippet}
              <!-- A record of a type the kind does not list (ADR-033): shown, moved and binned, never written here. -->
              <Block
                id={p.id}
                title={p.title}
                number={numbers.get(p.id)}
                hidden={hidden.has(p.id)}
                inherited={inherited.has(p.id)}
                {handle}
                content={unknownContent}
                contentLabel={`${kindName}, read-only`}
                onbody={() => {}}
                ontitle={() => notify({ kind: "info", key: "unknown-member", text: `A ${kindName} is read-only in this document.` })}
                onhide={(h) => run(() => setHidden(repo, model!, p.id, h))}
                onnew={() => run(() => newParagraphAfter(p.id))}
                onindent={(d) => onKey(p.id, d === 1 ? "in" : "out")}
                onmove={(dir) => onKey(p.id, dir)}
                onnavigate={(dir) => navigate(p.id, dir)}
                ondelete={() => toBin(p.id)}
              />
            {:else if p}
              {#snippet margin()}
                <AnnotationMargin
                  annotations={annotationsFor(essaySource(model!), p.id)}
                  variant={marginVariant}
                  active={[...pinnedIds, ...(showThread(p.id) ? [`comments:${p.id}`] : [])]}
                  onopen={(a) => openAnnotation(a, p.id)}
                  onremove={(a) => run(() => removeAttachment(repo, a.key))}
                  ondownload={downloadFile}
                />
              {/snippet}
              {#snippet countSlot()}
                <Count count={counts.own.get(p.id) ?? { words: 0, chars: 0 }} subtotal={counts.subtotal.get(p.id)} />
                {#if p.member}
                  <MemberFields
                    fields={p.member.extra.map((f) => ({ name: f.name, label: f.label ?? f.name.replaceAll("_", " "), value: f.value == null ? "" : String(f.value), hint: f.hint }))}
                    readonly={!!readOnlyReason}
                    oncommit={(name, v) => run(() => setMemberField(repo, p.id, p.member!.extra.find((f) => f.name === name)!, v))}
                  />
                {/if}
              {/snippet}
              <Block
                id={p.id}
                title={p.title}
                number={numbers.get(p.id)}
                body={p.body}
                hidden={hidden.has(p.id)}
                inherited={inherited.has(p.id)}
                count={countSlot}
                {handle}
                {margin}
                onzoom={() => setZoom(p.id)}
                oncopylink={() => copyLink(p.id)}
                oncopyagent={() => copyForAgent(p.id)}
                onattach={(files) => attach(p.id, files)}
                attachPolicy={policy}
                onimage={p.member ? undefined : () => openImageDraft(p.id)}
                onbody={(v) => run(() => setBody(repo, p.id, v, p.member?.bodyField))}
                ontitle={(v) => run(() => writeTitle(p.id, v))}
                onhide={(h) => run(() => setHidden(repo, model!, p.id, h))}
                onnew={() => run(() => newParagraphAfter(p.id))}
                onsplit={(before, after) => splitParagraph(p.id, before, after)}
                newName={p.member?.name}
                onaddtype={otherTypes(p)}
                mode={paragraphMode}
                onindent={(d) => onKey(p.id, d === 1 ? "in" : "out")}
                onmove={(dir) => onKey(p.id, dir)}
                onnavigate={(dir) => navigate(p.id, dir)}
                onpull={model!.draftContainerId
                  ? () => onDrop("draft", { id: p.id, from: "essay" }, { id: null, zone: "after" })
                  : undefined}
                ondelete={() => toBin(p.id)}
              />
              {#if showThread(p.id)}
                <CommentThread data-feature="essay.comments" {now} comments={model!.comments[p.id] ?? []} needsName={!hasActor} kinds={model!.canKind} onadd={(t, n, k) => comment(p.id, t, n, k)} onrespond={hasActor ? settle : undefined} onclose={() => closeThread(p.id)} />
              {/if}
            {/if}
            {#if imageDraftAfter === item.id}
              <ImageParagraphEditor id="image-new" {policy} attachedBytes={attached} onsave={(f, file) => saveImage(null, item.id, f, file)} oncancel={() => closeImageEditor(item.id)} />
            {/if}
          {/snippet}
        </BlockStack>
        {#if items.length > 0 && !zoomId}
          <Button variant="mono" class="essay-shell__add" data-testid="add-paragraph" data-feature="essay.paragraphs" onclick={() => run(() => `body:${addParagraph(repo, model!)}`)}>Add paragraph</Button>
        {/if}
      </article>
  {/if}
  </div>
    </Main>
{/snippet}

{#snippet inspectorPane()}
    <Inspector label="Panels">
      <div class="panel-rail" data-testid="rail">
{#if model && !readOnly}
        <Panel title="Layers" data-feature="essay.layers" persistKey="essay.layers" collapseWhen={NARROW}>
          <LayersPanel
            {layers}
            candrop={essayDrop}
            ondrop={(p, t) => onDrop("essay", p, t)}
            onhide={(id, h) => run(() => setHidden(repo, model!, id, h))}
            ondelete={toBin}
            onfold={toggleFold}
            onselect={(id) => document.querySelector<HTMLElement>(`[data-focus-key="body:${id}"]`)?.focus()}
            onkey={onKey}
          />
        </Panel>
        <Panel title="Draft" aside={draftItems.length} persistKey="essay.draft" collapseWhen={NARROW} bind:open={draftOpen}>
          <DraftTray
            items={draftItems}
            available={!!model.draftContainerId}
            unavailableReason="This essay has no draft area."
            candrop={draftDrop}
            ondrop={(p, t) => onDrop("draft", p, t)}
            onputback={putBack}
          />
        </Panel>
        <Panel title="Bin" aside={binItems.length} persistKey="essay.bin" collapseWhen={NARROW}>
          <BinTray
            items={binItems}
            onrestore={restore}
            onforget={forget}
          />
        </Panel>
{/if}
{#if model && essays.length > 1}
          <Panel title="Essays" aside={essays.length} persistKey="essay.browse" collapseWhen={NARROW}>
            <EssayBrowser groups={browsed} currentId={essayId} onopen={openEssay} />
          </Panel>
{/if}
{#if model && !readOnly}
        {#if boundaries.length || domain}
          <Panel title="Domain" aside={domain ? domain.problems.touched.length + "/" + (domain.problems.touched.length + domain.problems.untouched.length) : undefined} persistKey="essay.domain" collapseWhen={NARROW}>
            <DomainMap
              {boundaries}
              map={domain}
              onchoose={chooseBoundary}
              onopen={openDomainRecord}
            />
          </Panel>
        {/if}
        {#if model.notesContainerId}
          <Panel title="Notes" aside={model.notes.length} persistKey="essay.notes" collapseWhen={NARROW}>
            <NotesTray items={noteItems} onpin={pinReference} onopenrecord={openDomainRecord} />
          </Panel>
        {/if}
        {#if model.referencesContainerId}
          <Panel title="References" data-feature="essay.sources" aside={referenceItems.length} persistKey="essay.references" collapseWhen={NARROW}>
            <ReferencesTray
              essayId={essayId ?? undefined}
              items={referenceItems}
              paragraphs={paragraphChoices}
              {usedBytes}
              {policy}
              attachedBytes={attached}
              read={readReference}
              onpin={pinReference}
              onfocus={(id) => focusParagraph(id)}
              onremove={dropReference}
              onfiles={(files) => addRefs({ files })}
              onurls={(urls) => addRefs({ urls })}
              oncontext={addContext}
              onsearch={findExisting}
              onadd={addExisting}
              onlink={(id, paragraphId) => run(() => linkReference(repo, id, paragraphId))}
              onanswer={hasActor ? (id, kind) => run(() => respond(repo, id, kind, '', model?.commentsContainerId)) : undefined}
            />
          </Panel>
        {/if}
        <PinnedPane
          items={pinned}
          {reveal}
          onunpin={togglePin}
          onremove={(id) => run(() => removeAttachment(repo, id))}
          paragraphs={readOnly || !model.referencesContainerId ? [] : paragraphChoices}
          onquote={quote}
        />
{/if}
        {#if showAgents}{@render agents()}{/if}
      </div>
    </Inspector>
{/snippet}

<AppShell {shell} main={mainPane} inspector={showRail ? inspectorPane : undefined} inspectorLabel="Panels" />

{#snippet agents()}
  <Panel title="Agents" data-feature="shell.connect-ai" aside={agentStatus ? `${agentStatus.connected}/${agentStatus.total}` : undefined} persistKey={readOnly ? undefined : "essay.agents"} collapseWhen={NARROW} bind:open={agentsOpen}>
    {#snippet actions()}{#if agentStatus}<AgentPresence status={agentStatus} />{/if}{/snippet}
    {#if model}
      <Button size="sm" variant="mono" data-testid="copy-for-agent" onclick={() => copyForAgent(zoomId ?? undefined)}>Copy essay handoff</Button>
    {/if}
    {#if agentStatus}
      <AgentFeed
        {now}
        status={agentStatus}
        {paragraphLabel}
        onselect={focusParagraph}
      />
    {/if}
    {@render agentPanel?.(panelCtx)}
  </Panel>
{/snippet}
