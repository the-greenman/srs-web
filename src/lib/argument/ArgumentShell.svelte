<!--
  ArgumentShell — the built-in Argument view (srs-web#845, a lab view): one container mapped as a chain of
  main steps, supports beside each step and counters opposite, on a canvas that pans and zooms by touch,
  pen, mouse or trackpad. Double-tapping a step zooms into it: its supports and counters, and theirs, as a
  flowchart. A step that roots a section container drills into that container's own chain instead, so an
  argument is read from its sections. Address (ADR-023): `arg` the container, `z` the zoomed record, `id`
  the selection. A selection is also the human's attention (srs-rust#1344), so a paired agent's
  `attention_list` shows it; `ui_highlight` on a card's id pans to it. The map is re-read on every
  documentRevision, so an agent's writes appear as they land. It writes only comments and answers
  (InstanceNotes), never a record's fields. Model: argument-model.ts. Gestures: pan-zoom.ts.
-->
<script lang="ts">
  import { onDestroy, tick, untrack } from "svelte";
  import { type Address, type TrailEntry, parseAddress, pushAddress, readTrail, replaceAddress } from "$lib/address.js";
  import InstanceNotes from "$lib/InstanceNotes.svelte";
  import AppShell from "$lib/components/AppShell.svelte";
  import Breadcrumb from "$lib/components/Breadcrumb.svelte";
  import Button from "$lib/components/Button.svelte";
  import Inspector from "$lib/components/Inspector.svelte";
  import Main from "$lib/components/Main.svelte";
  import Modal from "$lib/components/Modal.svelte";
  import Notice from "$lib/components/Notice.svelte";
  import Toolbar from "$lib/components/Toolbar.svelte";
  import UnsavedStatus from "$lib/components/UnsavedStatus.svelte";
  import { BASE_GROUPS } from "$lib/components/shell-actions.js";
  import { usableEditors } from "$lib/editors/open-in.js";
  import type { EditorShellProps, OfferedEditor } from "$lib/editors/registry.js";
  import { humanise } from "$lib/labels.js";
  import { lensActions } from "$lib/lens/toolbar-actions.js";
  import { onActorChange } from "$lib/actor.js";
  import { bodyOf, firstLineOf, frontDoor } from "$lib/read/read-model.js";
  import { ShellState } from "$lib/shell-context.svelte.js";
  import { clearAttention, getContainer, getRecordOrNull, setAttention } from "$lib/srs-client.js";
  import { type ArgNode, type ArgumentMap, type Role, type Step, loadArgument, loadStepTree, paragraphs, shownAt, stagesOf } from "./argument-model.js";
  import { type View, centreOn, fit, frameOn, panZoom } from "./pan-zoom.js";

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
    onOpenExplorer,
    onOpenAgents,
    onOpenPackages,
    onOpenMerge,
    readOnlyReason = null,
    readOnly = false,
    onSaveCopy,
    address,
    addressState,
    offeredEditors = [],
    onOpenEditor,
  }: EditorShellProps & {
    offeredEditors?: OfferedEditor[];
    onOpenEditor?: (id: string, instanceId?: string) => void;
    readOnly?: boolean;
    onSaveCopy?: () => void;
    /** The parsed hash, kept by App's one popstate listener. */
    address: Address;
    /** history.state at that address (carries the trail). */
    addressState: unknown;
  } = $props();

  const shell = new ShellState({ wideEnabled: true });

  /** Where we are: set on a gesture, re-applied from App's address on popstate (as ReadShell). */
  let where = $state<{ containerId: string; zoom?: string; id?: string; stage?: number }>({ containerId: "" });
  let trail = $state<TrailEntry[]>([]);
  $effect(() => {
    const a = address, state = addressState;
    untrack(() => {
      // No container named (a bare `?editor=argument`): map the repository's root, as Read opens its front door.
      where = {
        containerId: a.argument || frontDoor(repo).containerId,
        zoom: a.zoomId,
        id: a.instanceId,
        stage: a.stage === undefined ? undefined : Number(a.stage),
      };
      trail = readTrail(state);
    });
  });

  const map = $derived.by((): { map?: ArgumentMap; error?: string } => {
    void documentRevision;
    if (!where.containerId) return {};
    try {
      return { map: loadArgument(repo, where.containerId) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  });
  const containerTitle = $derived.by(() => {
    void documentRevision;
    try {
      return getContainer(repo, where.containerId)?.title || "Argument";
    } catch {
      return "Argument";
    }
  });
  const labelOf = (id: string): string =>
    map.map?.steps.find((s) => s.id === id)?.label || getRecordOrNull(repo, id)?.displayLabel || id.slice(0, 8);
  /** The zoomed record's flowchart: any record can be zoomed, not only a step. */
  const zoomed = $derived.by((): { node?: ArgNode; error?: string } => {
    void documentRevision;
    const id = where.zoom;
    if (!id) return {};
    const step = map.map?.steps.find((s) => s.id === id);
    try {
      return { node: loadStepTree(repo, step ?? { id, label: labelOf(id) }) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  });
  /** Each card's text (first sentence, or whole when selected), read once per revision. */
  const texts = $derived.by(() => {
    void documentRevision;
    return new Map<string, string>();
  });
  /** A label with no spaces is a code (DC-DIAG-01): shown small, never as the card's heading. */
  const isCode = (label: string) => !/\s/.test(label.trim());
  /**
   * A card's heading. The engine labels a record by its type's identity field when it has one, and a
   * causal chain's is a citation code (DC-DIAG-01): then the record's own title, if it has one, heads it,
   * read with the engine's name ladder below the identity field.
   * ponytail: mirrors record_label.rs's ladder; ask the engine for a readable label if a second client needs it.
   */
  const headOf = (n: { id: string; label: string }): string =>
    !isCode(n.label)
      ? n.label
      : cached(`head:${n.id}`, () => {
          const v = getRecordOrNull(repo, n.id)?.fieldValues ?? {};
          for (const k of ["title", "heading", "name", "label"]) {
            const t = v[k];
            if (typeof t === "string" && t.trim()) return t;
          }
          return "";
        });
  /** A card's text: the record's prose, which reads; its label (often a code) when it has none. */
  const textOf = (n: { id: string; label: string }, whole = false) =>
    cached(`${whole}:${n.id}`, () => (whole ? bodyOf : firstLineOf)(repo, n.id)) || n.label;
  function cached(key: string, read: () => string): string {
    let f = texts.get(key);
    if (f === undefined) {
      try {
        f = read();
      } catch {
        f = "";
      }
      texts.set(key, f);
    }
    return f;
  }
  const stepOf = (id?: string): Step | undefined => map.map?.steps.find((s) => s.id === id);
  const selected = $derived(where.id ? { id: where.id, label: labelOf(where.id), step: stepOf(where.id) } : null);
  /** The selected record's whole text is open in a window. */
  let readOpen = $state(false);

  // ── Walk through: the chain unfolded stage by stage, what is still to come hidden ─────────────────
  const stages = $derived(map.map ? stagesOf(map.map.steps) : []);
  const walking = $derived(where.stage !== undefined && !where.zoom && stages.length > 0);
  const at = $derived(Math.max(0, Math.min(where.stage ?? 0, stages.length - 1)));
  /** Shown unless walking and not reached yet. */
  const shown = (step: number, part: "step" | Role) => !walking || shownAt(stages, at, step, part);
  /** The container's own overview: its identity record, else its anchor. */
  const overviewId = $derived.by(() => {
    void documentRevision;
    try {
      const c = getContainer(repo, where.containerId);
      return c?.identityInstanceId || c?.anchorInstanceId || undefined;
    } catch {
      return undefined;
    }
  });
  const PART = { overview: "Overview", step: "The step", support: "For", counter: "Against" } as const;
  const stageText = $derived.by(() => {
    const st = stages[at];
    if (!st || !map.map) return "";
    const left = map.map.steps.length - 1 - st.step;
    const where_ = st.step < 0 ? `${map.map.steps.length} steps` : `Step ${st.step + 1} of ${map.map.steps.length}`;
    return `${where_} · ${PART[st.part]}${st.step >= 0 && left > 0 ? ` · ${left} to come` : ""}`;
  });
  /** Go to stage `n`: select what it shows (so a paired agent sees it) and frame it. */
  function goStage(n: number): void {
    if (!stages.length) return;
    const i = Math.max(0, Math.min(n, stages.length - 1));
    const st = stages[i];
    const id = st.step < 0 ? overviewId : map.map?.steps[st.step]?.id;
    where = { ...where, stage: i, id };
    replaceAddress({ argument: where.containerId, stage: String(i), instanceId: id }, trail);
    void frameStage(st.step, st.part);
  }
  function stopWalk(): void {
    where = { ...where, stage: undefined };
    replaceAddress({ argument: where.containerId, zoomId: where.zoom, instanceId: where.id }, trail);
    void refit();
  }
  async function frameStage(step: number, part: string): Promise<void> {
    await tick();
    if (!viewport) return;
    const els: Element[] = [];
    if (step < 0) {
      const o = viewport.querySelector(".arg-overview");
      if (o) els.push(o);
    } else {
      const row = viewport.querySelectorAll(".arg-row")[step];
      const card = row?.querySelector(".arg-card.step");
      if (card) els.push(card);
      const side = part === "step" ? null : row?.querySelector(`.arg-side[data-kind="${part}"]`);
      if (side) els.push(side);
    }
    if (!els.length) return;
    const rs = els.map((e) => e.getBoundingClientRect());
    const left = Math.min(...rs.map((r) => r.left)), top = Math.min(...rs.map((r) => r.top));
    const box = new DOMRect(left, top, Math.max(...rs.map((r) => r.right)) - left, Math.max(...rs.map((r) => r.bottom)) - top);
    view = frameOn(view, viewport.getBoundingClientRect(), box);
  }
  /** Next and back from the keyboard or a presenter clicker (PageDown / PageUp), while walking. */
  $effect(() => {
    if (!walking) return;
    const onWindowKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (readOpen || t?.closest("input, textarea, select, [contenteditable], dialog")) return;
      if (["ArrowRight", "ArrowDown", "PageDown"].includes(e.key) || (e.key === " " && !t?.closest("button"))) {
        e.preventDefault();
        goStage(at + 1);
      } else if (["ArrowLeft", "ArrowUp", "PageUp"].includes(e.key)) {
        e.preventDefault();
        goStage(at - 1);
      }
    };
    window.addEventListener("keydown", onWindowKey);
    return () => window.removeEventListener("keydown", onWindowKey);
  });

  // ── Attention: what the human looks at, for paired agents (srs-rust#1344) ───────────────────────
  let attentionShared = $state(true);
  /** Bumped when the human names themselves: attention needs an actor, so it is set again then. */
  let actorTick = $state(0);
  onDestroy(onActorChange(() => actorTick++));
  $effect(() => {
    const containerId = where.containerId, recordId = where.zoom && !where.id ? where.zoom : where.id;
    const handle = repo;
    void actorTick;
    if (!containerId) return;
    untrack(() => (attentionShared = setAttention(handle, recordId ? { containerId, recordId } : { containerId })));
    // The handle captured here, not the prop: App drops `repo` before this view unmounts.
    return () => clearAttention(handle);
  });

  // ── Moves ────────────────────────────────────────────────────────────────────────────────────────
  function select(id: string | undefined): void {
    where = { ...where, id };
    replaceAddress({ argument: where.containerId, zoomId: where.zoom, stage: where.stage?.toString(), instanceId: id }, trail);
    // Beside the canvas the panel follows the selection; as a drawer it would cover it, so it waits to be opened.
    if (id && !shell.inspectorDrawer) shell.inspectorOpen = true;
  }
  function push(to: { containerId: string; zoom?: string }, next: TrailEntry[]): void {
    pushAddress({ argument: to.containerId, zoomId: to.zoom }, next);
    where = { ...to };
    trail = next;
  }
  const here = (): TrailEntry => ({ id: where.zoom ?? where.containerId, label: where.zoom ? labelOf(where.zoom) : containerTitle });
  /** Zoom into a record; a step with a section container drills into that container instead. */
  function enter(id: string): void {
    const section = map.map?.sections[id];
    if (section) push({ containerId: section }, [...trail, here()]);
    else if (id !== where.zoom) push({ containerId: where.containerId, zoom: id }, [...trail, here()]);
  }
  const back = (n = 1) => history.go(-n);
  const crumbs = $derived([
    ...trail.map((t, i) => ({ label: t.label, onclick: () => back(trail.length - i) })),
    { label: where.zoom ? labelOf(where.zoom) : containerTitle },
  ]);

  // ── Canvas: pan, pinch, wheel, tap ─────────────────────────────────────────────────────────────
  let viewport = $state<HTMLElement>();
  let canvas = $state<HTMLElement>();
  let view = $state<View>({ x: 0, y: 0, k: 1 });
  const idAt = (t: Element | null) => t?.closest<HTMLElement>("[data-block-id]")?.dataset.blockId;
  $effect(() => {
    const el = viewport;
    if (!el) return;
    const detach = panZoom(el, () => view, (v) => (view = v), (t, double) => {
      const id = idAt(t);
      if (double && id) enter(id);
      else select(id);
    });
    el.addEventListener("srsreveal", onReveal);
    return () => {
      detach();
      el.removeEventListener("srsreveal", onReveal);
    };
  });
  /** Fit the content when the place changes (not on every write, so the canvas stays put while an agent works). */
  async function refit(): Promise<void> {
    // Walking, the place is the current stage: frame it rather than the whole chain.
    if (walking && stages[at]) return frameStage(stages[at].step, stages[at].part);
    await tick();
    if (viewport && canvas) view = fit(viewport.getBoundingClientRect(), canvas.offsetWidth, canvas.offsetHeight, undefined, !!where.zoom);
  }
  $effect(() => {
    void where.containerId;
    void where.zoom;
    void map.map;
    untrack(() => {
      if (fittedFor !== `${where.containerId}/${where.zoom}` && map.map) {
        fittedFor = `${where.containerId}/${where.zoom}`;
        void refit();
      }
    });
  });
  let fittedFor = "";
  /** Refit when the frame turns between tall and wide (a rotated tablet), never on other resizes. */
  $effect(() => {
    const el = viewport;
    if (!el) return;
    let tall: boolean | null = null;
    const ro = new ResizeObserver(([e]) => {
      const now = e.contentRect.width < e.contentRect.height;
      if (tall !== null && now !== tall) void refit();
      tall = now;
    });
    ro.observe(el);
    return () => ro.disconnect();
  });
  /** `ui_highlight` on a card: App asks before scrolling; this canvas pans instead (srs-web#845). */
  function onReveal(e: Event): void {
    const card = (e.target as Element).closest("[data-block-id]");
    if (!viewport || !card) return;
    e.preventDefault();
    view = centreOn(view, viewport.getBoundingClientRect(), card.getBoundingClientRect());
  }
  function zoomBy(f: number): void {
    if (!viewport) return;
    const r = viewport.getBoundingClientRect();
    const k = Math.min(3, Math.max(0.15, view.k * f));
    const s = k / view.k;
    view = { k, x: r.width / 2 - (r.width / 2 - view.x) * s, y: r.height / 2 - (r.height / 2 - view.y) * s };
  }
  function onKey(e: KeyboardEvent, id: string): void {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (where.id === id) enter(id);
      else select(id);
    }
  }

  function openExplorer(): void {
    const a = parseAddress(location.hash);
    // `z` here names an argument record, not an essay zoom: it is not carried out of this view.
    pushAddress({ essayId: a.essayId, paragraphId: a.paragraphId });
    onOpenExplorer?.();
  }
  const barActions = $derived(
    lensActions(
      {
        onsave: onSave && !readOnly ? () => void onSave() : undefined,
        onexport: onExport,
        onexportsrsj: onExportSrsj,
        onsavecopy: readOnly ? onSaveCopy : undefined,
        onopenanother: onOpenAnother,
        onopenagents: onOpenAgents,
        onopenpackages: readOnly ? undefined : onOpenPackages,
        onopenmerge: readOnly ? undefined : onOpenMerge,
        onopenexplorer: openExplorer,
        editors: usableEditors(offeredEditors),
        onopeneditor: onOpenEditor ? (id) => onOpenEditor(id) : undefined,
      },
      { shell, saving, dirty: documentDirty }
    )
  );
  const mark = (role?: Role) => (role === "counter" ? "▲" : role === "support" ? "●" : "");
  const kind = (t?: string) => (t ? humanise(t) : "");
  const rel = (t?: string) => (t ? humanise(t.replace(/^.*\//, "")) : "");
</script>

{#snippet card(n: ArgNode, role: Role | undefined, size: "step" | "mini")}
  <div
    class="arg-card {size}"
    class:prose={"prose" in n && n.prose}
    data-kind={role ?? "step"}
    data-block-id={n.id}
    data-testid="arg-card"
    role="button"
    tabindex="0"
    aria-pressed={where.id === n.id}
    aria-label="{role ? `${role}: ` : ''}{n.label}"
    onkeydown={(e) => onKey(e, n.id)}
  >
    <div class="arg-head">
      {#if role}<span class="arg-mark" aria-hidden="true">{mark(role)}</span>{/if}
      <span class="arg-type">{kind(n.typeName)}{#if n.relationType}<span class="arg-rel"> · {rel(n.relationType)}</span>{/if}</span>
      {#if isCode(n.label)}<span class="arg-code">{n.label}</span>{/if}
    </div>
    {#if headOf(n)}<div class="arg-name">{headOf(n)}</div>{/if}
    {#if textOf(n) !== n.label}<div class="arg-label">{textOf(n)}</div>{/if}
    {#if size === "step"}
      <div class="arg-counts">
        {#if n.supports.length}<span class="arg-count" data-kind="support">● {n.supports.length}</span>{/if}
        {#if n.counters.length}<span class="arg-count" data-kind="counter">▲ {n.counters.length}</span>{/if}
        {#if map.map?.sections[n.id]}<span class="arg-count">Section</span>{/if}
      </div>
    {:else if n.more || n.supports.length + n.counters.length}
      <div class="arg-more">{n.supports.length + n.counters.length || "More"} below</div>
    {/if}
  </div>
{/snippet}

{#snippet branch(n: ArgNode, role: Role, level: number)}
  <li class="arg-branch" data-kind={role}>
    {@render card(n, role, "mini")}
    <!-- One level shown under each card; double-tap a card to open its own for and against. -->
    {#if level < 2 && (n.supports.length || n.counters.length)}
      <ul class="arg-sub">
        {#each n.supports as c (c.id)}{@render branch(c, "support", level + 1)}{/each}
        {#each n.counters as c (c.id)}{@render branch(c, "counter", level + 1)}{/each}
      </ul>
    {/if}
  </li>
{/snippet}

{#snippet focus(n: ArgNode)}
  <div class="arg-focus">
    <div class="arg-focus-card">{@render card(n, undefined, "step")}</div>
    {#each [["support", "For", n.supports], ["counter", "Against", n.counters]] as const as [role, head, list] (role)}
      <section class="arg-col" data-kind={role} aria-label={head}>
        <h3 class="arg-col-head">{mark(role)} {head} · {list.length}</h3>
        {#if list.length}
          <ul class="arg-list">{#each list as c (c.id)}{@render branch(c, role, 1)}{/each}</ul>
        {:else}
          <p class="arg-empty">None recorded.</p>
        {/if}
      </section>
    {/each}
  </div>
{/snippet}

{#snippet mainPane()}
  <Main>
    {#snippet bar()}
      <Toolbar title={documentTitle} actions={barActions} groups={BASE_GROUPS}>
        {#snippet status()}
          {#if documentDirty}<UnsavedStatus />{/if}
        {/snippet}
      </Toolbar>
    {/snippet}
    <div class="arg-main" data-testid="argument-shell">
      <nav class="arg-trail" aria-label="Where you are">
        {#if trail.length}<Button size="sm" data-testid="arg-back" onclick={() => back(1)}>Back</Button>{/if}
        <Breadcrumb items={crumbs} />
        {#if walking}
          <span class="arg-walk" data-testid="arg-walk">
            <Button onclick={() => goStage(at - 1)} disabled={at === 0} data-testid="arg-walk-back">◀ Back</Button>
            <Button variant="primary" onclick={() => goStage(at + 1)} disabled={at >= stages.length - 1} data-testid="arg-walk-next">Next ▶</Button>
            <span class="arg-walk-status" aria-live="polite">{stageText}</span>
            <Button size="sm" onclick={stopWalk}>Show all</Button>
          </span>
        {:else if !where.zoom && map.map?.steps.length}
          <Button size="sm" data-testid="arg-walk-start" onclick={() => goStage(0)}>Walk through</Button>
        {/if}
        <span class="arg-zoom">
          {#if selected}<Button size="sm" data-testid="arg-read" onclick={() => (readOpen = true)}>Read in full</Button>{/if}
          <Button size="sm" aria-label="Zoom out" onclick={() => zoomBy(1 / 1.25)}>−</Button>
          <Button size="sm" onclick={refit}>Fit</Button>
          <Button size="sm" aria-label="Zoom in" onclick={() => zoomBy(1.25)}>+</Button>
        </span>
      </nav>
      {#if !onSave && readOnlyReason}<Notice kind="info">{readOnlyReason}</Notice>{/if}
      {#if !attentionShared && !readOnly}
        <Notice kind="info">Add a comment with your name once so agents can see what you select.</Notice>
      {/if}
      {#if map.error}
        <Notice kind="error">This container cannot be mapped: {map.error}</Notice>
      {:else if map.map}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="arg-viewport" bind:this={viewport} data-testid="arg-viewport">
          <div
            class="arg-canvas"
            bind:this={canvas}
            style="transform: translate({view.x}px, {view.y}px) scale({view.k})"
          >
            {#if where.zoom && zoomed.node}
              {@render focus(zoomed.node)}
            {:else if where.zoom}
              <p class="arg-empty">This record cannot be opened here: {zoomed.error ?? "not found"}</p>
            {:else if map.map.steps.length === 0}
              <p class="arg-empty">This container has no entries to map.</p>
            {:else}
              {#if walking && overviewId}
                <section class="arg-overview" data-block-id={overviewId} data-testid="arg-overview">
                  <h2 class="arg-overview-title">{containerTitle}</h2>
                  {@render reading({ id: overviewId, label: containerTitle })}
                </section>
              {/if}
              <ol class="arg-chain">
                {#each map.map.steps as s, i (s.id)}
                  <li class="arg-row" class:arg-hidden={!shown(i, "step")}>
                    <div class="arg-side" data-kind="support" class:arg-hidden={!shown(i, "support")}>
                      {#each s.supports as n (n.id)}{@render card(n, "support", "mini")}{/each}
                    </div>
                    {@render card(s, undefined, "step")}
                    <div class="arg-side" data-kind="counter" class:arg-hidden={!shown(i, "counter")}>
                      {#each s.counters as n (n.id)}{@render card(n, "counter", "mini")}{/each}
                    </div>
                  </li>
                {/each}
              </ol>
            {/if}
          </div>
        </div>
      {/if}
    </div>
    {#if readOpen && selected}
      <Modal title={headOf(selected) || selected.label} testid="arg-read-modal" style="--modal-max-width: var(--argument-read-width)" onCancel={() => (readOpen = false)}>
        {@render reading(selected)}
        {#snippet actions()}
          <Button onclick={() => (readOpen = false)}>Close</Button>
        {/snippet}
      </Modal>
    {/if}
  </Main>
{/snippet}

{#snippet inspectorPane()}
  <Inspector label="Selected">
  <div class="arg-inspector" data-testid="arg-inspector">
    {#if selected}
      {#if isCode(selected.label)}<span class="arg-code">{selected.label}</span>{/if}
      <h2 class="arg-title">{headOf(selected) || selected.label}</h2>
      {@render reading(selected)}
      <div class="arg-actions">
        {#if map.map?.sections[selected.id]}
          <Button size="sm" onclick={() => enter(selected.id)}>Open its section</Button>
        {:else if selected.id !== where.zoom}
          <Button size="sm" onclick={() => enter(selected.id)}>Zoom in</Button>
        {/if}
      </div>
      {#if selected.step?.links.length}
        <h3>Leads to</h3>
        <ul class="arg-links">
          {#each selected.step.links as l (l.to + l.relationType)}
            <li><button type="button" class="arg-link" onclick={() => select(l.to)}>{rel(l.relationType)} → {headOf({ id: l.to, label: labelOf(l.to) }) || labelOf(l.to)}</button></li>
          {/each}
        </ul>
      {/if}
      {#if !readOnly}<InstanceNotes {repo} instanceId={selected.id} revision={documentRevision} heading />{/if}
    {:else}
      <p class="arg-hint">Tap a card to select it; your agent sees what you select. Double-tap to zoom into it. Drag to move, pinch or scroll to zoom.</p>
      {#if map.map?.unshown.length}
        <details class="arg-unshown">
          <summary>Links this view does not place</summary>
          <ul>
            {#each map.map.unshown as u (u.relationType)}<li>{rel(u.relationType)}: {u.count}</li>{/each}
          </ul>
        </details>
      {/if}
    {/if}
  </div>
  </Inspector>
{/snippet}

{#snippet reading(n: { id: string; label: string })}
  {#if textOf(n, true) !== n.label}
    <div class="arg-body">{#each paragraphs(textOf(n, true)) as p, i (i)}<p>{p}</p>{/each}</div>
  {/if}
{/snippet}

<div class="arg-shell">
  <AppShell {shell} main={mainPane} inspector={inspectorPane} inspectorLabel="Selected" />
</div>

<style>
  .arg-main {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
  }
  .arg-trail {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
    padding: var(--space-xs) var(--space-md);
    border-bottom: var(--rule-soft);
  }
  /* Walk through: future stages keep their place (no jumps as they appear) but are not seen. */
  .arg-hidden {
    visibility: hidden;
  }
  .arg-walk {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
  }
  .arg-walk-status {
    font-size: var(--size-base);
    color: var(--color-text-strong);
    font-variant-numeric: tabular-nums;
  }
  .arg-overview {
    box-sizing: border-box;
    max-width: var(--argument-read-width);
    margin-block-end: var(--argument-gap);
    padding: var(--space-md);
    background: var(--color-surface-raised);
    border: 1px solid var(--color-line);
    border-inline-start: 4px solid var(--argument-step);
    border-radius: var(--radius-md);
  }
  .arg-overview-title {
    margin: 0 0 var(--space-sm);
    font-size: var(--size-md);
    color: var(--color-text-strong);
  }
  .arg-zoom {
    margin-inline-start: auto;
    display: flex;
    gap: var(--space-2xs);
  }
  .arg-viewport {
    position: relative;
    flex: 1;
    min-height: 60vh;
    overflow: hidden;
    touch-action: none;
    background: var(--argument-canvas-bg);
    container-type: size;
    cursor: grab;
  }
  .arg-canvas {
    position: absolute;
    top: 0;
    left: 0;
    transform-origin: 0 0;
    padding: var(--space-xl);
    width: max-content;
  }
  .arg-empty {
    color: var(--color-muted);
  }

  /* The chain: steps top to bottom in a tall frame (supports left, counters right, as the sketch);
     left to right in a wide one (supports above, counters below). */
  .arg-chain,
  .arg-list,
  .arg-sub {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  /* One grid for the whole chain, each step a subgrid track, so every step sits on one line however
     many supports or counters it carries. */
  .arg-chain {
    display: grid;
    grid-template-rows: auto auto auto;
    grid-auto-flow: column;
    column-gap: var(--argument-gap);
    row-gap: var(--space-sm);
  }
  .arg-row {
    display: grid;
    grid-row: span 3;
    grid-template-rows: subgrid;
    grid-template-areas: "supports" "step" "counters";
    justify-items: center;
  }
  .arg-row > :global(.arg-card.step) {
    grid-area: step;
  }
  .arg-side[data-kind="support"] {
    grid-area: supports;
    align-self: end;
  }
  .arg-side[data-kind="counter"] {
    grid-area: counters;
    align-self: start;
  }
  .arg-side {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-xs);
    justify-content: center;
    max-width: var(--argument-step-width);
  }
  .arg-row:not(:last-child) > :global(.arg-card.step)::after {
    content: "→";
    position: absolute;
    left: 100%;
    top: 50%;
    width: var(--argument-gap);
    text-align: center;
    transform: translateY(-50%);
    color: var(--argument-line);
    font-size: var(--size-lg);
  }
  @container (aspect-ratio < 1) {
    .arg-chain {
      grid-template-rows: none;
      grid-template-columns: auto auto auto;
      grid-auto-flow: row;
      row-gap: var(--argument-gap);
      column-gap: var(--space-sm);
    }
    .arg-row {
      grid-row: auto;
      grid-column: span 3;
      grid-template-rows: none;
      grid-template-columns: subgrid;
      grid-template-areas: "supports step counters";
      align-items: center;
    }
    .arg-side {
      flex-direction: column;
      max-width: none;
    }
    .arg-side[data-kind="support"] {
      align-self: center;
      align-items: flex-end;
    }
    .arg-side[data-kind="counter"] {
      align-self: center;
      align-items: flex-start;
    }
    .arg-row:not(:last-child) > :global(.arg-card.step)::after {
      content: "↓";
      left: 50%;
      top: 100%;
      width: auto;
      height: var(--argument-gap);
      transform: translateX(-50%);
    }
  }

  /* Cards: a step is the strong card; a support carries a circle, a counter a triangle (not colour alone). */
  .arg-card {
    box-sizing: border-box;
    background: var(--color-surface-raised);
    border: 1px solid var(--color-line);
    border-inline-start: 4px solid var(--argument-step);
    border-radius: var(--radius-md);
    padding: var(--space-xs) var(--space-sm);
    cursor: pointer;
    text-align: start;
  }
  .arg-card.step {
    position: relative;
    width: var(--argument-step-width);
    border: 2px solid var(--argument-step);
    padding: var(--space-sm) var(--space-md);
  }
  /* A telling's own words (a note), set apart from the claims it refers to. */
  .arg-card.step.prose {
    border-style: dashed;
    border-color: var(--color-line);
    background: transparent;
    font-style: italic;
  }
  .arg-card.mini {
    width: var(--argument-mini-width);
    font-size: var(--size-sm);
  }
  .arg-card[data-kind="support"] {
    border-inline-start-color: var(--argument-support);
  }
  .arg-card[data-kind="counter"] {
    border-inline-start-color: var(--argument-counter);
  }
  .arg-card[aria-pressed="true"] {
    outline: var(--focus-ring);
    outline-offset: var(--focus-offset);
    box-shadow: var(--shadow-popover);
  }
  .arg-card:focus-visible {
    outline: var(--focus-ring);
    outline-offset: var(--focus-offset);
  }
  .arg-head {
    display: flex;
    gap: var(--space-2xs);
    align-items: baseline;
    font-size: var(--size-xs);
    color: var(--color-muted);
    letter-spacing: var(--tracking-label);
  }
  .arg-card[data-kind="support"] .arg-mark {
    color: var(--argument-support);
  }
  .arg-card[data-kind="counter"] .arg-mark {
    color: var(--argument-counter);
  }
  .arg-label {
    display: -webkit-box;
    -webkit-line-clamp: var(--argument-clamp);
    line-clamp: var(--argument-clamp);
    -webkit-box-orient: vertical;
    overflow: hidden;
    font-size: var(--size-base);
    color: var(--color-text-strong);
    line-height: var(--leading-body);
  }
  .arg-name {
    display: -webkit-box;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    -webkit-box-orient: vertical;
    overflow: hidden;
    margin-block-end: var(--space-2xs);
    font-size: var(--size-base);
    font-weight: var(--weight-bold);
    color: var(--color-text-strong);
    line-height: var(--leading-tight);
  }
  .arg-code {
    margin-inline-start: auto;
    font-size: var(--size-xs);
    color: var(--color-muted);
    font-variant-numeric: tabular-nums;
  }
  .arg-counts,
  .arg-more {
    display: flex;
    gap: var(--space-sm);
    margin-top: var(--space-2xs);
    font-size: var(--size-xs);
    color: var(--color-muted);
  }
  .arg-count[data-kind="support"] {
    color: var(--argument-support);
  }
  .arg-count[data-kind="counter"] {
    color: var(--argument-counter);
  }

  /* Zoomed in: the record in the middle, what is for it on its left and what is against it on its
     right, as the sketch; each with its own for and against indented below it. */
  .arg-focus {
    display: grid;
    grid-template-columns: auto auto auto;
    grid-template-areas: "support focus counter";
    column-gap: var(--argument-gap);
    align-items: start;
  }
  .arg-focus-card {
    grid-area: focus;
  }
  .arg-col[data-kind="support"] {
    grid-area: support;
  }
  .arg-col[data-kind="counter"] {
    grid-area: counter;
  }
  .arg-col {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
    padding-block-start: var(--space-xs);
    border-block-start: 2px solid var(--argument-line);
  }
  .arg-col[data-kind="support"] {
    border-block-start-color: var(--argument-support);
  }
  .arg-col[data-kind="counter"] {
    border-block-start-color: var(--argument-counter);
  }
  .arg-col-head {
    margin: 0;
    font-size: var(--size-sm);
    color: var(--color-text-strong);
  }
  .arg-list,
  .arg-sub {
    display: flex;
    flex-direction: column;
    gap: var(--space-xs);
  }
  .arg-sub {
    margin-block-start: var(--space-xs);
    padding-inline-start: var(--space-md);
    border-inline-start: 1px solid var(--argument-line);
  }
  @container (aspect-ratio < 1) {
    .arg-focus {
      grid-template-columns: auto auto;
      grid-template-areas: "focus focus" "support counter";
      row-gap: var(--argument-gap);
      justify-items: center;
    }
    .arg-col {
      justify-self: stretch;
    }
  }

  .arg-inspector {
    padding: var(--space-md);
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
  }
  .arg-title {
    font-size: var(--size-md);
    color: var(--color-text-strong);
    line-height: var(--leading-tight);
    margin: 0;
  }
  .arg-inspector .arg-code {
    margin-inline-start: 0;
  }
  .arg-body {
    font-size: var(--size-base);
    line-height: var(--leading-body);
    max-width: var(--argument-measure);
  }
  .arg-body p {
    margin: 0 0 var(--space-sm);
  }
  .arg-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-xs);
  }
  .arg-links {
    list-style: none;
    padding: 0;
    margin: 0;
  }
  .arg-link {
    background: none;
    border: 0;
    padding: var(--space-2xs) 0;
    text-align: start;
    cursor: pointer;
    color: var(--color-text);
    text-decoration: underline;
  }
  .arg-hint,
  .arg-unshown {
    color: var(--color-muted);
    font-size: var(--size-sm);
  }
</style>
