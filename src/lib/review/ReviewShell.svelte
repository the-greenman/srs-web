<!--
  ReviewShell — one place for everything in the repository that waits for a person: proposed decisions,
  suggested records and agents' unanswered suggestions, questions and tasks. The queue is grouped by where
  each ask came from (the conversation, with the person's own words beside it); the inspector shows one
  ask as origin first, then what is asked, then what it links to, then the answers. Every kind is
  answered here: a decision by the engine's lifecycle moves, a suggestion by a tick or a deny, a comment
  by agree or disagree, and any of them by "I cannot review this" with a reason. Nothing is answered in
  bulk. review.ts reads and writes; this file is layout and events.
-->
<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { commentsAvailable } from "$lib/comments.js";
  import ActorChip from "$lib/components/ActorChip.svelte";
  import AppShell from "$lib/components/AppShell.svelte";
  import Button from "$lib/components/Button.svelte";
  import CardField from "$lib/components/CardField.svelte";
  import Inspector from "$lib/components/Inspector.svelte";
  import InspectorTrigger from "$lib/components/InspectorTrigger.svelte";
  import Main from "$lib/components/Main.svelte";
  import MarkdownView from "$lib/components/MarkdownView.svelte";
  import Notice from "$lib/components/Notice.svelte";
  import Panel from "$lib/components/Panel.svelte";
  import TagChip from "$lib/components/TagChip.svelte";
  import Textarea from "$lib/components/Textarea.svelte";
  import Toolbar from "$lib/components/Toolbar.svelte";
  import UnsavedStatus from "$lib/components/UnsavedStatus.svelte";
  import { BASE_GROUPS, commonActions } from "$lib/components/shell-actions.js";
  import { definitionToComposites, definitionToFields } from "$lib/editor/blueprint-fields.js";
  import type { EditorShellProps } from "$lib/editors/registry.js";
  import InstanceNotes from "$lib/InstanceNotes.svelte";
  import { ShellState } from "$lib/shell-context.svelte.js";
  import { getNote, getRecordOrNull, typeSchema } from "$lib/srs-client.js";
  import type { AgentWriteGuard, SchemaDefinition } from "$lib/srs-client.js";
  import NoteProse from "../../rendering/NoteProse.svelte";
  import RecordProse from "../../rendering/RecordProse.svelte";
  import {
    ASK_KIND_LABEL,
    type Ask,
    type AskKind,
    type ReviewModel,
    answerAsk,
    askTransitions,
    denyAsk,
    groupByOrigin,
    loadAskLinks,
    loadReview,
    returnAsk,
    reviewWriteGuard,
    tickAsk,
    transitionAsk,
  } from "./review.js";

  let {
    repo,
    repoName,
    documentTitle = repoName,
    onExport,
    onExportSrsj,
    onSave,
    saving = false,
    documentDirty = false,
    documentRevision = 0,
    onOpenAnother,
    onOpenAgents,
    onOpenPackages,
    onOpenMerge,
    readOnlyReason = null,
    onAgentWriteGuard,
  }: EditorShellProps = $props();

  const shell = new ShellState({ wideEnabled: true });
  const barActions = $derived(
    commonActions(
      {
        onsave: onSave ? () => void onSave() : undefined,
        onexport: onExport,
        onexportsrsj: onExportSrsj,
        onopenagents: onOpenAgents,
        onopenpackages: onOpenPackages,
        onopenmerge: onOpenMerge,
        onopenanother: onOpenAnother,
      },
      { shell, saving }
    )
  );

  let model = $state<ReviewModel | null>(null);
  let error = $state<string | null>(null);
  let selectedId = $state<string | null>(null);
  let kind = $state<AskKind | "all">("all");
  let showReturned = $state(false);
  /** A final lifecycle move waits for a second press. */
  let confirming = $state<string | null>(null);
  /** The "I cannot review this" reason box is open. */
  let returning = $state(false);
  let reason = $state("");
  let lastGuard: AgentWriteGuard | undefined;

  const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
  const KINDS: AskKind[] = ["decision", "suggestion", "comment"];

  function reload(): void {
    try {
      model = loadReview(repo);
      error = null;
    } catch (e) {
      error = msg(e);
    }
    const prev = lastGuard;
    lastGuard = (model && reviewWriteGuard(model)) || undefined;
    onAgentWriteGuard?.(lastGuard ?? null, lastGuard ? undefined : prev);
  }
  onDestroy(() => onAgentWriteGuard?.(null, lastGuard));
  // Own writes and agent (MCP) writes both bump documentRevision; this is the one reload.
  $effect(() => {
    documentRevision;
    untrack(reload);
  });

  const waiting = $derived((model?.asks ?? []).filter((a) => !a.returned));
  const returned = $derived((model?.asks ?? []).filter((a) => a.returned));
  const pool = $derived(showReturned ? returned : waiting);
  const count = (k: AskKind) => pool.filter((a) => a.kind === k).length;
  const groups = $derived(groupByOrigin(kind === "all" ? pool : pool.filter((a) => a.kind === kind)));
  // A long group shows its first rows only: the queue stays a list of origins, not of every record.
  const GROUP_ROWS = 8;
  let expanded = $state<Record<string, boolean>>({});
  const selected = $derived<Ask | null>(model?.asks.find((a) => a.id === selectedId) ?? null);
  const position = $derived(selected ? pool.findIndex((a) => a.id === selected.id) : -1);

  const subject = $derived.by(() => {
    void documentRevision;
    if (!selected) return null;
    const record = getRecordOrNull(repo, selected.subjectId);
    if (!record) {
      const note = getNote(repo, selected.subjectId);
      return note ? { note } : null;
    }
    try {
      const definition = typeSchema(repo, record.typeId, record.typeVersion).schema as unknown as SchemaDefinition;
      return { record, fields: definitionToFields(definition), composites: definitionToComposites(definition) };
    } catch {
      return { record, fields: [], composites: [] };
    }
  });
  const links = $derived.by(() => {
    void documentRevision;
    return selected ? loadAskLinks(repo, selected.subjectId) : [];
  });
  const transitions = $derived.by(() => {
    void documentRevision;
    try {
      return selected ? askTransitions(repo, selected) : [];
    } catch {
      return [];
    }
  });
  const hasComments = $derived.by(() => {
    void documentRevision;
    try {
      return commentsAvailable(repo);
    } catch {
      return false;
    }
  });

  function open(id: string): void {
    selectedId = id;
    confirming = null;
    returning = false;
    reason = "";
    if (shell.inspectorDrawer) shell.inspectorOpen = true;
  }

  /** Run an answer, then move to the next ask still waiting (the answered one leaves the queue). */
  function answer(fn: () => void): void {
    const next = pool[position + 1]?.id ?? pool[position - 1]?.id ?? null;
    try {
      fn();
      error = null;
    } catch (e) {
      error = msg(e);
      return;
    }
    confirming = null;
    returning = false;
    reason = "";
    selectedId = next;
  }

  function move(ask: Ask, name: string, isFinal: boolean): void {
    if (isFinal && confirming !== name) {
      confirming = name;
      return;
    }
    answer(() => transitionAsk(repo, ask, name));
  }

  const day = (at?: string) => (at ? at.slice(0, 10) : "");
  const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
</script>

<div data-testid="review-shell">
  <AppShell {shell} inspectorLabel="Ask">
    {#snippet main()}
      <Main>
        {#snippet bar()}
          <Toolbar title={documentTitle} actions={barActions} groups={BASE_GROUPS}>
            {#snippet status()}
              {#if documentDirty}<UnsavedStatus onOpen={open} canOpen={(id) => !!model?.asks.some((a) => a.id === id)} />{/if}
            {/snippet}
            {#snippet trail()}<InspectorTrigger />{/snippet}
          </Toolbar>
        {/snippet}
        {#if !onSave && readOnlyReason}<Notice kind="info" testid="readonly-reason">{readOnlyReason}</Notice>{/if}
        {#if error}<Notice kind="error" testid="review-error">{error}</Notice>{/if}
        <div class="workspace review" data-testid="review-queue">
          <header class="review__head">
            <h2 class="review__heading">Waiting for you</h2>
            <div class="review__filter" role="group" aria-label="Show">
              <Button size="sm" variant="mono" active={!showReturned} aria-pressed={!showReturned} data-testid="review-waiting" onclick={() => (showReturned = false)}>Waiting {waiting.length}</Button>
              <Button size="sm" variant="mono" active={showReturned} aria-pressed={showReturned} data-testid="review-returned" onclick={() => (showReturned = true)}>Sent back {returned.length}</Button>
            </div>
            <div class="review__filter" role="group" aria-label="Kind">
              <Button size="sm" variant="mono" active={kind === "all"} aria-pressed={kind === "all"} onclick={() => (kind = "all")}>All {pool.length}</Button>
              {#each KINDS as k (k)}
                <Button size="sm" variant="mono" active={kind === k} aria-pressed={kind === k} data-testid={`review-kind-${k}`} onclick={() => (kind = k)}>{ASK_KIND_LABEL[k]} {count(k)}</Button>
              {/each}
            </div>
          </header>
          {#each groups as g (g.key)}
            <section class="review__group" data-testid="review-group" data-origin={g.key || "none"}>
              <h3 class="review__group-title">{g.title} <span class="review__count">{g.asks.length}</span></h3>
              {#if g.origin.words[0]?.words}
                <blockquote class="review__said" data-part="said">{g.origin.words[0].words}</blockquote>
              {:else if !g.key}
                <p class="review__none">Nothing links these to a conversation or to a person's words.</p>
              {/if}
              <ul class="review__asks">
                {#each expanded[g.key] ? g.asks : g.asks.slice(0, GROUP_ROWS) as a (a.id)}
                  <li>
                    <button type="button" class="review__ask" class:review__ask--selected={a.id === selectedId} aria-current={a.id === selectedId ? "true" : undefined} data-testid="review-ask" data-kind={a.kind} onclick={() => open(a.id)}>
                      <span class="review__ask-kind">{a.kind === "comment" ? sentence(a.commentKind ?? "comment") : a.kind === "decision" ? "Decision" : sentence(a.typeName)}</span>
                      <span class="review__ask-title">{a.title}</span>
                      {#if a.kind === "comment"}<span class="review__ask-about">on {a.subjectLabel}</span>{/if}
                      <span class="review__ask-who">{a.madeBy?.name ?? a.madeBy?.id ?? "Unattributed"}{a.madeAt ? `, ${day(a.madeAt)}` : ""}</span>
                    </button>
                  </li>
                {/each}
              </ul>
              {#if g.asks.length > GROUP_ROWS}
                <Button size="sm" variant="mono" aria-expanded={!!expanded[g.key]} data-testid="review-group-more" onclick={() => (expanded[g.key] = !expanded[g.key])}>{expanded[g.key] ? "Show fewer" : `Show all ${g.asks.length}`}</Button>
              {/if}
            </section>
          {:else}
            <p class="review__empty" data-testid="review-empty">{showReturned ? "You have sent nothing back." : "Nothing is waiting for you."}</p>
          {/each}
        </div>
      </Main>
    {/snippet}

    {#snippet inspector()}
      <Inspector label="Ask">
        {#if selected}
          {@const ask = selected}
          <Panel title="Where this comes from" collapsible={false} class="inspector__section">
            <div class="review-origin" data-testid="review-origin" data-origin={ask.origin.key || "none"}>
              <CardField label={ask.kind === "comment" ? "Asked by" : "Made by"}>
                <ActorChip actor={ask.madeBy} />{#if ask.madeAt}<span class="review-origin__when">{day(ask.madeAt)}</span>{/if}
              </CardField>
              {#if ask.origin.key}
                <CardField label="Conversation">{ask.origin.title}</CardField>
              {:else}
                <Notice kind="warning" testid="review-no-origin">No origin recorded. Nothing links this to a conversation or to your words, so there is nothing to check it against. You can send it back.</Notice>
              {/if}
              {#each ask.origin.words as w (w.id)}
                <figure class="review-origin__words" data-testid="review-words" data-direct={w.direct}>
                  <figcaption>{w.direct ? "Derived from these words" : "Said in the same conversation"}{w.title ? `: ${w.title}` : ""}</figcaption>
                  <blockquote><MarkdownView value={w.words} /></blockquote>
                  {#if w.source}<p class="review-origin__source">{w.source}</p>{/if}
                </figure>
              {/each}
              {#if ask.origin.via.length}
                <CardField label="By way of">
                  <ul class="review-links">{#each ask.origin.via as v (v.id)}<li>{v.label}</li>{/each}</ul>
                </CardField>
              {/if}
              {#if ask.places.length}
                <CardField label="Kept in">
                  <span class="review-origin__places">{#each ask.places as p (p.containerId)}<TagChip label={p.title} />{/each}</span>
                </CardField>
              {/if}
            </div>
          </Panel>

          <Panel title={ask.kind === "comment" ? `${sentence(ask.commentKind ?? "comment")} on ${ask.subjectLabel}` : ASK_KIND_LABEL[ask.kind]} collapsible={false} class="inspector__section">
            <div data-testid="review-asked">
              {#if ask.text}<div class="review-asked__text"><MarkdownView value={ask.text} /></div>{/if}
              {#if subject && "record" in subject && subject.record}
                <RecordProse record={subject.record} fields={subject.fields} composites={subject.composites} heading="h3" />
              {:else if subject && "note" in subject}
                <NoteProse note={subject.note} title={ask.subjectLabel} heading="h3" />
              {/if}
            </div>
          </Panel>

          <Panel title="Linked to" collapsible={false} class="inspector__section">
            <ul class="review-links" data-testid="review-links">
              {#each links as l (l.relationId)}
                <li><span class="review-links__rel">{l.direction === "out" ? l.relationType : `${l.relationType} (from)`}</span> {l.otherLabel}{#if l.otherType}<span class="review-links__type"> {l.otherType}</span>{/if}</li>
              {:else}
                <li class="t-muted">No links.</li>
              {/each}
            </ul>
          </Panel>

          <Panel title="Your answer" collapsible={false} class="inspector__section">
            <div class="review-answer" data-testid="review-answer">
              {#if ask.returned}
                <p class="t-muted">You sent this back with a comment. It is under Sent back.</p>
              {:else}
                <div class="review-answer__acts">
                  {#if ask.kind === "decision"}
                    {#each transitions as t (t.name)}
                      <Button size="sm" disabled={!!t.requiresRelation} title={t.requiresRelation ? "Needs a successor record: do this in the Governance editor" : undefined}
                        data-testid={`review-move-${t.name}`} onclick={() => move(ask, t.name, t.toIsFinal)}>{confirming === t.name ? `Confirm ${t.name}` : sentence(t.name)}</Button>
                    {:else}
                      <p class="t-muted">The lifecycle allows no move from {ask.state}.</p>
                    {/each}
                  {:else if ask.kind === "suggestion"}
                    <Button size="sm" variant="primary" disabled={!model?.containers.affirmed} title={model?.containers.affirmed ? undefined : "This repository has no Affirmed container"} data-testid="review-tick" onclick={() => answer(() => tickAsk(repo, model!, ask))}>Tick: rely on this</Button>
                    <Button size="sm" disabled={!model?.containers.setAside} title={model?.containers.setAside ? undefined : "This repository has no Set aside container"} data-testid="review-deny" onclick={() => answer(() => denyAsk(repo, ask))}>Deny: set aside</Button>
                  {:else}
                    <Button size="sm" variant="primary" data-testid="review-agree" onclick={() => answer(() => answerAsk(repo, ask, "agree"))}>Agree</Button>
                    <Button size="sm" data-testid="review-disagree" onclick={() => answer(() => answerAsk(repo, ask, "disagree"))}>Disagree</Button>
                  {/if}
                  <Button size="sm" variant="mono" active={returning} disabled={!model?.canReturn} title={model?.canReturn ? undefined : "Needs the comments package (1.1.0) to record why"} data-testid="review-cannot" onclick={() => (returning = !returning)}>I cannot review this</Button>
                </div>
                {#if returning}
                  <div class="review-answer__return">
                    <Textarea bind:value={reason} rows={2} aria-label="Why you cannot review this" placeholder="What is missing: where it came from, the context, or it is not yours to judge" data-testid="review-reason" />
                    <Button size="sm" data-testid="review-send-back" onclick={() => answer(() => returnAsk(repo, ask, reason))}>Send back</Button>
                  </div>
                {/if}
              {/if}
            </div>
          </Panel>

          {#if hasComments}
            <Panel title="Discussion" collapsible={false} class="inspector__section">
              {#key ask.subjectId}<InstanceNotes {repo} instanceId={ask.subjectId} revision={documentRevision} />{/key}
            </Panel>
          {/if}
        {:else}
          <p class="t-muted">Open an ask to see where it came from and answer it.</p>
        {/if}
      </Inspector>
    {/snippet}
  </AppShell>
</div>

<style>
  .review { display: grid; gap: var(--space-md); align-content: start; }
  .review__head { display: grid; gap: var(--space-xs); }
  .review__heading { margin: 0; }
  .review__filter { display: flex; flex-wrap: wrap; gap: var(--space-xs); }
  .review__group { display: grid; gap: var(--space-xs); padding-block-start: var(--space-sm); border-top: 1px solid var(--color-line); }
  .review__group-title { margin: 0; font-size: var(--size-sm); }
  .review__count { color: var(--color-muted); font-weight: 400; }
  .review__said { margin: 0; padding-inline-start: var(--space-sm); border-inline-start: 3px solid var(--color-line); color: var(--color-muted); display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .review__none, .review__empty { margin: 0; color: var(--color-muted); }
  .review__asks { display: grid; gap: var(--space-2xs, 2px); margin: 0; padding: 0; list-style: none; }
  .review__ask { display: grid; grid-template-columns: 8rem 1fr auto; gap: var(--space-xs) var(--space-sm); align-items: baseline; width: 100%; padding: var(--space-xs); border: 1px solid transparent; border-radius: var(--radius-sm, 4px); background: none; color: inherit; font: inherit; text-align: start; cursor: pointer; }
  .review__ask:hover { background: var(--color-surface-2, rgb(0 0 0 / 4%)); }
  .review__ask--selected { border-color: var(--color-line); background: var(--color-surface-2, rgb(0 0 0 / 4%)); }
  .review__ask-kind, .review__ask-who, .review__ask-about { color: var(--color-muted); font-size: var(--size-xs, 0.8rem); }
  .review__ask-title { font-weight: 600; overflow-wrap: anywhere; }
  .review__ask-about { grid-column: 2; }
  @media (max-width: 40rem) {
    .review__ask { grid-template-columns: 1fr; }
    .review__ask-about { grid-column: 1; }
  }
  .review-origin { display: grid; gap: var(--space-xs); }
  .review-origin__when { margin-inline-start: var(--space-xs); color: var(--color-muted); }
  .review-origin__words { margin: 0; display: grid; gap: var(--space-2xs, 2px); }
  .review-origin__words figcaption, .review-origin__source { margin: 0; color: var(--color-muted); font-size: var(--size-xs, 0.8rem); }
  .review-origin__words blockquote { margin: 0; padding-inline-start: var(--space-sm); border-inline-start: 3px solid var(--color-line); }
  .review-origin__places { display: inline-flex; flex-wrap: wrap; gap: var(--space-xs); }
  .review-asked__text { margin-block-end: var(--space-sm); padding-block-end: var(--space-sm); border-bottom: 1px solid var(--color-line); }
  .review-links { display: grid; gap: var(--space-2xs, 2px); margin: 0; padding: 0; list-style: none; }
  .review-links__rel, .review-links__type { color: var(--color-muted); font-size: var(--size-xs, 0.8rem); }
  .review-answer { display: grid; gap: var(--space-sm); }
  .review-answer__acts { display: flex; flex-wrap: wrap; gap: var(--space-xs); }
  .review-answer__return { display: grid; gap: var(--space-xs); justify-items: start; }
</style>
