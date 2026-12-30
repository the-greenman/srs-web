<!--
  Styleguide — hidden live specimen page (/styleguide, srs-web#420, ADR-019). Mounts the REAL
  components with fixture props (src/styleguide/fixtures.ts); no SRS semantics (ADR-001).
  The theme switcher sets data-theme on <html>; demo.css is imported here only.
-->
<script lang="ts">
  import { DocumentChangesState, setDocumentChanges } from "$lib/document-changes.svelte.js";
  const sgChanges = setDocumentChanges(new DocumentChangesState());
  sgChanges.view = { total: 3, unsaved: true, groups: [] };
  import "./styles/themes/demo.css";
  import { onMount, type Snippet } from "svelte";
  import {
    ActionBar, ActionMenu, HelpDialog, UiSpot, ActorChip, ActorMark, ActorStack, AgentFeed, AttachmentGlyph, AttachmentPreview, BinTray, Block, BlockStack, Button, Checkbox, Modal,
    CommentBadge, Count, CommentThread, LinkProposals, DraftTray, EyeToggle, Field, HoverCard, IconButton, InlineText, Input,
    LayersPanel, LinkedRecord, RemedyCard, MarkdownHelp, MarkdownText, MethodBoard, AgentPanel, McpConnection, ChangesPanel, UnsavedStatus, Panel, ProblemCard, AnnotationMargin, PinnedPane, ReferencesTray, NotesTray, TrayEntry, Select, Tag,
    TagChip, StoredValue, Textarea, Notice, LoadProgress, SectionHeader, SourceRow, AttachDrop, RepoSize, Diagnostics, Toast, ToastHost, SrsMark, Wordmark,
  } from "$lib/components";
  import UpgradePlan from "$lib/components/UpgradePlan.svelte";
  import MemberFields from "$lib/components/MemberFields.svelte";
  import PackagesDialog from "$lib/components/PackagesDialog.svelte";
  import InstallPlan from "$lib/components/InstallPlan.svelte";
  import MergePlan from "$lib/components/MergePlan.svelte";
  import VisualEditor from "$lib/components/VisualEditor.svelte";
  import Landing from "$lib/components/Landing.svelte";
  import EssayHome from "$lib/components/EssayHome.svelte";
  import RecentRepos from "$lib/components/RecentRepos.svelte";
  import LandingFrame from "$lib/components/LandingFrame.svelte";
  import FolderOpen from "@lucide/svelte/icons/folder-open";
  import GitBranch from "@lucide/svelte/icons/git-branch";
  import SourceChooser from "$lib/components/SourceChooser.svelte";
  import LiveRegions from "$lib/components/LiveRegions.svelte";
  import { notify } from "$lib/notices.svelte";
  import { pairingMinutesLeft } from "$lib/components/agent-panel";
  import EssayBrowser from "$lib/components/EssayBrowser.svelte";
  import EssayReader from "$lib/components/EssayReader.svelte";
  import ImageParagraph from "$lib/components/ImageParagraph.svelte";
  import ImageParagraphEditor from "$lib/components/ImageParagraphEditor.svelte";
  import ToolbarSpecimen from "./styleguide/ToolbarSpecimen.svelte";
  import ShellSpecimen from "./styleguide/ShellSpecimen.svelte";
  import SiteSpecimen from "./styleguide/SiteSpecimen.svelte";
  import Frame from "./styleguide/Frame.svelte";
  import RecordsView from "$lib/generic/RecordsView.svelte";
  import RelationGraph from "$lib/generic/RelationGraph.svelte";
  import Breadcrumb from "$lib/components/Breadcrumb.svelte";
  import NavTree from "$lib/components/NavTree.svelte";
  import DocumentPicker from "$lib/components/DocumentPicker.svelte";
  import type { NavTreeNode } from "$lib/nav-tree.js";
  import LensSwitcher from "$lib/lens/LensSwitcher.svelte";
  import Collection from "$lib/lens/Collection.svelte";
  import Focus from "$lib/lens/Focus.svelte";
  import Context from "$lib/lens/Context.svelte";
  import ReadPage from "$lib/read/ReadPage.svelte";
  import Icons from "./styleguide/icons";
  import { initWasm } from "$lib/srs-client";
  import * as fx from "./styleguide/fixtures";
  import { HEADER_GROUPS } from "$lib/essay/header-actions";

  const noop = () => {};
  const KEY = "srs-web.styleguide.theme";
  const pickerOptions = [
    { id: "p1", title: "On small democracy" },
    { id: "p2", title: "Beating the bounds: how a repository finds its edges and keeps them in view" },
    { id: "p3", title: "Interview notes" },
  ];
  let pickerCurrent = $state("p2");
  const treeNodes: NavTreeNode[] = [
    { id: "t-art", label: "Articles", parentId: null, detail: "section", lazy: true },
    { id: "t-art-1", label: "Purpose and scope", parentId: "t-art", kind: "record", count: 2 },
    { id: "t-art-2", label: "Membership", parentId: "t-art", detail: "section" },
    { id: "t-art-2a", label: "Admitting a member", parentId: "t-art-2", kind: "record" },
    { id: "t-art-2b", label: "Notes from the meeting", parentId: "t-art-2", detail: "note", kind: "note" },
    { id: "t-roles", label: "Roles", parentId: null, detail: "section" },
    { id: "t-roles-1", label: "Chair", parentId: "t-roles", kind: "record" },
    { id: "t-log", label: "Decision log", parentId: null, detail: "section" },
  ];
  let treeOpen = $state(new Set<string>(["t-art"]));
  let treeActive = $state<string | null>("t-art-1");
  let treeOpenAll = $state(new Set<string>(["t-art", "t-art-2", "t-roles"]));
  const sections = [
    ["tokens", "Tokens"],
    ["buttons", "Buttons and icons"],
    ["icons", "Icons"],
    ["menus", "Menus and popovers"],
    ["toolbar", "Toolbar"],
    ["chips", "Chips and badges"],
    ["navtree", "Navigation tree"],
    ["docpicker", "Document picker"],
    ["actors", "Actors"],
    ["srs-mark", "SRS mark"],
    ["annotations", "Annotations and comments"],
    ["paragraph", "Paragraph"],
    ["panels", "Panels and trays"],
    ["agents", "Agent library"],
    ["shell", "Page frame"],
    ["records", "Records and map"],
    ["lenses", "Lenses"],
    ["read", "Read"],
    ["method", "Method board"],
    ["chooser", "Source chooser"],
    ["landing", "Landing"],
    ["notices", "Notices"],
    ["attachments", "Attachments"],
    ["forms", "Form controls"],
    ["dialogs", "Dialogs"],
  ];

  const agentGroupTitles: Record<string, string> = {
    none: "No relay (a seeded agent stays hidden)",
    empty: "One relay, no agents",
    several: "Several relays and agents: online, saved with a long name, in use elsewhere",
    errors: "Connection errors: rejected and failed",
    pairing: "Pairing shown: connector URL, code, expiry",
  };
  let theme = $state("Default");
  let wasm = $state<"loading" | "ready" | string>("loading");
  let swatchValues = $state<Record<string, string>>({});
  let tokenValues = $state<Record<string, string>>({});
  let text = $state("Editable text");
  let input = $state("Hello");
  let choice = $state("one");
  let area = $state("Some\nlines");
  let pressed = $state(false);
  let helpAnchor = $state<HTMLButtonElement>();
  let helpOpen = $state(false);

  function apply(t: string) {
    const root = document.documentElement;
    if (t === "Demo") root.dataset.theme = "demo";
    else delete root.dataset.theme;
    try {
      localStorage.setItem(KEY, t);
    } catch {}
    // Re-read after the cascade settles so swatches follow the theme.
    requestAnimationFrame(readTokens);
  }
  function readTokens() {
    const cs = getComputedStyle(document.documentElement);
    swatchValues = Object.fromEntries(
      [...fx.swatches, ...fx.sizes, ...fx.spaces, ...fx.radii].map((n) => [n, cs.getPropertyValue(n).trim()])
    );
    tokenValues = Object.fromEntries(fx.componentTokens.map((n) => [n, cs.getPropertyValue(n).trim()]));
  }

  onMount(() => {
    try {
      theme = localStorage.getItem(KEY) === "Demo" ? "Demo" : "Default";
    } catch {}
    apply(theme);
    initWasm().then(
      () => (wasm = "ready"),
      (e) => (wasm = e instanceof Error ? e.message : String(e))
    );
    return () => delete document.documentElement.dataset.theme;
  });
</script>

<svelte:head>
  <meta name="robots" content="noindex" />
  <title>Styleguide</title>
</svelte:head>

{#snippet thread()}<CommentThread comments={[...fx.comments, ...fx.longComments]} onadd={noop} />{/snippet}

{#snippet gated(content: Snippet)}
  {#if wasm === "ready"}
    {@render content()}
  {:else if wasm === "loading"}
    <p>Loading…</p>
  {:else}
    <p role="alert">Markdown unavailable: {wasm}</p>
  {/if}
{/snippet}

{#snippet md(value: string, label: string, mode: 'source' | 'visual' = 'source')}
  {#snippet inner()}<MarkdownText {value} base="block" {label} oncommit={noop} {mode} />{/snippet}
  {@render gated(inner)}
{/snippet}

{#snippet rail()}
  <Panel title="Layers" aside={fx.layers.length + fx.longLayers.length}>
    <LayersPanel layers={[...fx.layers, ...fx.longLayers]} ondrop={noop} onhide={noop} onfold={noop} onselect={noop} onkey={noop} />
  </Panel>
  <Panel title="Draft"><DraftTray items={[...fx.draftItems, ...fx.longDraftItems]} ondrop={noop} onputback={noop} /></Panel>
  <Panel title="Bin"><BinTray items={[...fx.binItems, ...fx.longBinItems]} onrestore={noop} onforget={noop} /></Panel>
  <Panel title="References" aside={fx.referenceItems.length}><ReferencesTray items={fx.referenceItems} paragraphs={fx.referenceParagraphs} usedBytes={2.3 * fx.MB} read={(id) => ({ text: fx.referenceItems.find((r) => r.id === id)?.preview ?? "" })} onpin={noop} onanswer={noop} onfocus={noop} onremove={noop} onfiles={noop} onurls={noop} oncontext={noop} onlink={noop} onsearch={(q) => (q.trim().length < 2 ? [] : [{ id: "c1", label: "Small groups decide better", type: "claim" }])} onadd={noop} /></Panel>
  <Panel title="References in groups" aside={fx.manyReferences.length}><ReferencesTray items={fx.manyReferences} paragraphs={[...fx.referenceParagraphs, { id: "d1", label: "What the practice cost", draft: true }]} read={() => ({ text: "" })} onpin={noop} onanswer={noop} onfocus={noop} onremove={noop} onlink={noop} /></Panel>
  <Panel title="Reading entry"><TrayEntry kind="source · transcript" title="A long title wraps onto as many lines as it needs and is never cut" preview={fx.referenceItems[0].preview} read={() => ({ text: fx.referenceItems[0].preview ?? "" })} /></Panel>
  <Panel title="Notes" aside={fx.noteItems.length}><NotesTray items={fx.noteItems} onpin={noop} onopenrecord={noop} /></Panel>
  {#snippet pinnedPane()}<PinnedPane items={[...fx.pinned, ...fx.urlPinned, ...fx.longPinned]} onunpin={noop} onremove={noop} />{/snippet}
  {@render gated(pinnedPane)}
  <Panel title="Agents">
    <AgentFeed status={fx.agentStatus} now={fx.NOW} paragraphLabel={fx.paragraphLabel} onselect={noop} />
    <AgentPanel
      relays={fx.relays} agents={fx.panelAgents} now={fx.NOW}
      onAddRelay={() => null} onUpdateRelay={() => null} onRemoveRelay={() => null} onSetDefault={noop}
      onConnectNew={noop} onConnect={noop} onDisconnect={noop} onForget={noop} onRename={noop} onRotate={noop} onTakeover={noop}
      pair={async () => fx.agentGroups.pairing.pairing.data}
    />
  </Panel>
  <Panel title="Comments">{@render gated(thread)}</Panel>
{/snippet}

<main class="sg">
  <header class="sg__bar">
    <h1>Styleguide</h1>
    <Field label="Theme" id="sg-theme">
      <Select id="sg-theme" bind:value={theme} options={["Default", "Demo"]} onchange={(e) => apply(e.currentTarget.value)} />
    </Field>
  </header>
  <nav class="sg__toc" aria-label="Sections">
    {#each sections as [id, title]}<a href="#{id}">{title}</a>{/each}
  </nav>

  <section id="tokens">
    <h2>Tokens</h2>
    <h3>Colour</h3>
    <div class="sg__grid">
      {#each fx.swatches as n}
        <div class="sg__swatch">
          <div class="sg__chip" style:background="var({n})"></div>
          <span>{n}</span><span>{swatchValues[n]}</span>
        </div>
      {/each}
    </div>
    <h3>Type scale</h3>
    {#each fx.sizes as n}
      <div style:font-size="var({n})">{n} {swatchValues[n]} — The quick brown fox</div>
    {/each}
    <h3>Spacing</h3>
    {#each fx.spaces as n}
      <div class="sg__swatch"><span>{n} {swatchValues[n]}</span><div class="sg__space" style:width="var({n})"></div></div>
    {/each}
    <h3>Radius</h3>
    {#each fx.radii as n}<div class="sg__swatch"><span>{n} {swatchValues[n]}</span></div>{/each}
    <h3>Component tokens</h3>
    <div class="sg__tokens" data-testid="sg-component-tokens">
      {#each fx.componentTokens as n}<span>{n}</span><span>{tokenValues[n]}</span>{/each}
    </div>
  </section>

  <section id="buttons">
    <h2>Buttons and icons</h2>
    <h3>Button md</h3>
    <div class="sg__row">
      {#each ["primary", "secondary", "ghost", "mono"] as const as v}
        <Button variant={v}>{v}</Button>
      {/each}
      <Button variant="mono" active>mono active</Button>
      <Button variant="mono" active={pressed} onclick={() => (pressed = !pressed)}>toggle</Button>
      <Button disabled>disabled</Button>
      <Button variant="primary" disabled>primary disabled</Button>
    </div>
    <h3>Button sm</h3>
    <div class="sg__row">
      {#each ["primary", "secondary", "ghost", "mono"] as const as v}
        <Button size="sm" variant={v}>{v}</Button>
      {/each}
      <Button size="sm" disabled>disabled</Button>
    </div>
    <h3>IconButton</h3>
    <div class="sg__row">
      <IconButton icon={Icons.plus} label="Plain" />
      <IconButton icon={Icons.plus} label="Outline" variant="outline" />
      <IconButton icon={Icons.eye} label="Pressed" variant="outline" pressed />
      <IconButton icon={Icons.eye} label="Not pressed" variant="outline" pressed={false} />
      <IconButton icon={Icons.plus} label="Small" size="sm" variant="outline" />
      <IconButton icon={Icons.plus} label="Disabled" variant="outline" disabled />
    </div>
  </section>

  <section id="icons">
    <h2>Icons</h2>
    <p>Every icon the UI uses (Lucide, ADR-020).</p>
    <div class="sg__row">
      {#each Object.entries(Icons) as [name, icon]}
        <IconButton {icon} label={name} variant="outline" />
      {/each}
    </div>
  </section>

  <section id="menus">
    <h2>Menus and popovers</h2>
    <h3>ActionMenu</h3>
    <div class="sg__row">
      <ActionMenu actions={fx.menuActions} label="Opening" />
    </div>
    <h3>ActionBar: the first action primary, the next ones secondary, the rest in the ⋯</h3>
    <div class="sg__row"><ActionBar actions={fx.barActions} visible={3} label="Three actions" testid="sg-bar-three" /></div>
    <div class="sg__row"><ActionBar actions={fx.barActionsMany} visible={3} label="Five actions" testid="sg-bar-five" /></div>
    <Frame width="15rem" caption="ActionBar, narrow 15rem: wraps"><ActionBar actions={fx.barActionsMany} visible={3} label="Narrow" testid="sg-bar-narrow" /></Frame>
    <h3>Inside an overflow container (top layer, never clipped)</h3>
    <div class="sg__scroll" data-testid="sg-popover-scroll">
      <div class="sg__scroll-pad"></div>
      <ActionMenu actions={fx.menuActions} label="Scrolled" testid="sg-scroll-menu" />
      <button type="button" class="sg__outside" data-testid="sg-outside-button">Another button</button>
    </div>
    <h3>MarkdownHelp, standalone (anchored to the button)</h3>
    <div class="sg__row">
      <IconButton bind:ref={helpAnchor} icon={Icons["circle-question-mark"]} label="Help anchor" variant="outline" />
    </div>
    <MarkdownHelp id="sg-md-help" anchor={helpAnchor} bind:open={helpOpen} />
    <div class="sg__row"><Button size="sm" variant="mono" popovertarget="sg-md-help" popovertargetaction="toggle">Toggle help</Button></div>
    <h3>HoverCard (static)</h3>
    <HoverCard static kind="note" title="Interview notes" text="A read-only preview card." relation="evidences" onremove={noop} />
    <h3>HoverCard (static, long text)</h3>
    <HoverCard static kind="note" title="Interview notes" text={'A longer reading card. '.repeat(24)} relation="evidences" onremove={noop} />
    <h3>AttachmentPreview</h3>
    <div><AttachmentPreview kind="spreadsheet" title="Budget sheet" text="Q3 budget figures, clamped to three lines when pinned." relation="evidences" clamp /></div>
    <h3>Margin overflow (+N)</h3>
    <AnnotationMargin annotations={fx.annotations} max={2} onopen={noop} />
  </section>

  <section id="toolbar">
    <h2>Toolbar</h2>
    <p class="sg__note">One registry, one renderer. The tier is forced here; the live bar picks it from the width.
      Document is pinned open; View and the narrow overflow open on click.</p>
    {#each [["1440px", "full", "Full tier, 1440px: labelled menus, lone Help icon", "document"], ["768px", "compact", "Compact tier, 768px: icon-only menus", undefined], ["390px", "narrow", "Narrow tier, 390px: title, Save, one overflow", undefined]] as const as [width, tier, caption, pinned]}
      <figure class="sg__figure">
        <figcaption>{caption}</figcaption>
        <div class="sg__frame sg__toolbar" data-testid="sg-toolbar-frame" data-tier={tier} style:width>
          <ToolbarSpecimen title="On small democracy" {tier} {pinned} groups={HEADER_GROUPS} actions={fx.toolbarActions}>
            {#snippet status()}<span>Unsaved changes</span>{/snippet}
          </ToolbarSpecimen>
        </div>
      </figure>
    {/each}
    <h3>Toolbar: read-only document (opened from a link): no Save, Save a copy… in Document</h3>
    <div class="sg__frame sg__toolbar" style:width="768px">
      <ToolbarSpecimen title="meeting" tier="full" groups={HEADER_GROUPS} actions={fx.readOnlyToolbarActions} />
    </div>
    <Notice kind="info">Opened from semanticops.com, read-only. Use Document &gt; Save a copy… to keep an editable copy.</Notice>
    <h3>Toolbar: Save disabled (clean) and a lead slot</h3>
    <div class="sg__frame sg__toolbar" style:width="768px">
      <ToolbarSpecimen title="A clean document" tier="compact" groups={HEADER_GROUPS} actions={fx.toolbarActions.map((a) => (a.kind === "primary" ? { ...a, enabled: false } : a))}>
        {#snippet lead()}<IconButton icon={Icons["circle-question-mark"]} label="Lead slot" />{/snippet}
      </ToolbarSpecimen>
    </div>
  </section>

  <section id="chips">
    <h2>Chips and badges</h2>
    <div class="sg__row">{#each fx.statuses as s}<Tag status={s}>{s}</Tag>{/each}</div>
    <div class="sg__row">
      <TagChip label="topic" onSelect={noop} />
      <TagChip label="selected" selected onSelect={noop} />
      <TagChip label="removable" onRemove={noop} />
      <ActorChip actor={fx.human} />
      <CommentBadge count={0} label="Add comment" onclick={noop} />
      <CommentBadge count={3} label="3 comments" onclick={noop} />
      <AttachmentGlyph kind="note" title="Interview notes" text="Preview text" />
      <AttachmentGlyph kind="spreadsheet" title="Budget" pinned />
      <EyeToggle label="Opening" />
      <EyeToggle hidden label="Opening" />
    </div>
  </section>

  <section id="navtree">
    <h2>Navigation tree</h2>
    <p class="sg__note">NavTree: the rail's tree for a large repository. Collapsed by default, a filter box that opens the ancestors of every
      match, the current item scrolled into view, arrow keys with Home and End, and the open set remembered when a storage key is given.
      A note carries a mark; a count can trail a row. Left: one level open. Right: filtered to "member".</p>
    <div class="sg__row">
      <Frame width="20rem" caption="NavTree, filterable, one section open" testid="sg-navtree">
        <div class="nav" style="padding: var(--space-xs) 0">
          <NavTree label="Specimen structure" nodes={treeNodes} bind:expanded={treeOpen} activeId={treeActive} filterable onselect={(n) => (treeActive = n.id)} testid="sg-navtree-tree" />
        </div>
      </Frame>
      <Frame width="20rem" caption="NavTree, everything open" testid="sg-navtree-open">
        <div class="nav" style="padding: var(--space-xs) 0">
          <NavTree label="Specimen structure, open" nodes={treeNodes} bind:expanded={treeOpenAll} activeId="t-art-2a" onselect={noop} />
        </div>
      </Frame>
    </div>
  </section>

  <section id="docpicker">
    <h2>Document picker</h2>
    <p class="sg__note">DocumentPicker: the current document title is the control, with a chevron and no field box at rest. It opens a
      searchable combobox: Recent documents first, then all, titles in full, the current one marked, and a "New document" row.
      The full title shows on hover. Below 40rem the list opens as a full-width sheet.</p>
    <div class="sg__row">
      <Frame width="26rem" caption="DocumentPicker, closed" testid="sg-docpicker">
        <DocumentPicker label="Essay" options={pickerOptions} currentId={pickerCurrent} onselect={(id) => (pickerCurrent = id)} onnew={noop} testid="sg-docpicker-ctl" />
      </Frame>
    </div>
  </section>

  <section id="actors">
    <h2>Actors</h2>
    <p>Shape tells kind, not colour: a human is a circle, an agent a notched square. No actor is "Unattributed".</p>
    <h3>Compact and full, side by side</h3>
    <div class="sg__pairs" data-testid="sg-actor-pairs">
      {#each [fx.human, ...fx.agents, fx.unattributed] as a}
        <div class="sg__pair"><ActorMark actor={a} /><ActorMark actor={a} size="sm" /><ActorChip actor={a} /></div>
      {/each}
    </div>
    <h3>Stack: 3 (no overflow), 6 (+3), with an unattributed entry</h3>
    <div class="sg__row">
      <ActorStack actors={[fx.human, ...fx.agents.slice(0, 2)]} />
      <ActorStack actors={fx.manyActors} />
      <ActorStack actors={[fx.unattributed, fx.agents[0]]} />
    </div>
  </section>

  <section id="essay-reader">
    <h2>Essay reader</h2>
    <p class="sg__note">A finished essay for someone reading it: title, purpose and paragraphs, with none of the writer's tools. A read-only essay shows this.</p>
    {#snippet essayReader()}
    <EssayReader
      reading={{
        title: "On small democracy",
        purpose: "What groups of a few dozen people can decide for themselves.",
        paragraphs: [
          { id: "p1", body: "Most decisions that shape a life are made in small rooms." },
          { id: "p2", body: "A group that keeps its own record can **check** what it decided, and [why](https://example.org)." },
        ],
      }}
    />
    {/snippet}
    {@render gated(essayReader)}
  </section>

  <section id="image-paragraph">
    <h2>Image paragraph</h2>
    <p class="sg__note">One essay image (srs-web#764): full width, or its own size on the left, centre or right, never wrapped by text. Shown only as an image element. With no readable image, the alt text in a placeholder.</p>
    <ImageParagraph alt="A white circle on green" caption="Full width, with a caption" bytes={fx.imageSvgFx} />
    <ImageParagraph alt="Original size, left" size="original" align="left" bytes={fx.imageSvgFx} />
    <ImageParagraph alt="Original size, centre" caption="Original size, centred" size="original" bytes={fx.imageSvgFx} />
    <ImageParagraph alt="Original size, right" size="original" align="right" bytes={fx.imageSvgFx} />
    <ImageParagraph alt="A picture that was never attached" />
  </section>

  <section id="image-paragraph-editor">
    <h2>Image paragraph editor</h2>
    <p class="sg__note">Adding or editing an essay image paragraph (srs-web#765, behind a flag until srs-web#766): the image by picker or drop, alt text (required), caption, size and, at original size, alignment. A refusal shows in plain words.</p>
    <ImageParagraphEditor id="sg-image-new" onsave={async () => "This SVG contains a script or a link to another file, so it can't be used. Export it again as a plain SVG."} oncancel={() => {}} />
    <ImageParagraphEditor id="sg-image-edit" initial={{ alt: "A white circle on green", caption: "Original size, right", size: "original", align: "right" }} bytes={fx.imageSvgFx} onsave={async () => null} oncancel={() => {}} />
  </section>

  <section id="essay-browser">
    <h2>Essay browser</h2>
    <p>Essays grouped by domain, newest first, each with its family: the essay it was copied from or to, and the paragraphs it shares. Essays with no domain come last.</p>
    <EssayBrowser
      currentId="e1"
      onopen={noop}
      groups={[
        { boundaryId: "b", label: "Small groups", depth: 0, essays: [
          { id: "e2", title: "Copy of On small democracy", createdAt: "2026-10-02", sharedParagraphs: 3, family: [{ essayId: "e1", title: "On small democracy", shared: 3, kind: "parent" }] },
          { id: "e1", title: "On small democracy", createdAt: "2026-10-01", sharedParagraphs: 3, family: [{ essayId: "e2", title: "Copy of On small democracy", shared: 3, kind: "child" }] },
        ] },
        { boundaryId: "n", label: "Local governance", depth: 1, essays: [{ id: "e4", title: "Councils", createdAt: "2026-09-20", sharedParagraphs: 0, family: [] }] },
        { boundaryId: null, label: "No domain yet", depth: 0, essays: [{ id: "e3", title: "Loose notes", createdAt: "", sharedParagraphs: 0, family: [] }] },
      ]}
    />
  </section>

  <section id="wordmark">
    <h2>Wordmark</h2>
    <p class="sg__note">The SemanticOps name: Semantic regular, Ops bold, tight tracking. Sizes sm, md, lg.</p>
    <div class="sg__row" data-testid="sg-wordmark">
      {#each ["sm", "md", "lg"] as const as size}
        <figure class="sg__figure">
          <figcaption>{size}</figcaption>
          <Wordmark {size} />
        </figure>
      {/each}
    </div>
  </section>

  <section id="srs-mark">
    <h2>SRS mark</h2>
    <p class="sg__note">The upright S: an ink half and a paper half split by an S line, a seed of the opposite colour in each, an ink rim.
      Decorative, always beside a text label. Colours are --srs-mark-ink, --srs-mark-paper and --srs-mark-line; the Theme switcher reskins it.</p>
    <div class="sg__row sg__marks" data-testid="sg-srs-mark">
      {#each [[16, "16px: the picker size"], [24, "24px"], [96, "96px"]] as const as [size, caption]}
        <figure class="sg__figure">
          <figcaption>{caption}</figcaption>
          <SrsMark {size} />
        </figure>
      {/each}
    </div>
  </section>

  <section id="annotations">
    <h2>Annotations and comments</h2>
    <h3>Margin: compact, expanded and narrow (inline, as under the phone breakpoint)</h3>
    <div class="sg__margins">
      <div class="sg__col" style:width="var(--margin-width-compact)"><AnnotationMargin annotations={fx.annotationSet(4)} onopen={noop} /></div>
      <div class="sg__col" style:width="var(--margin-width-wide)"><AnnotationMargin annotations={fx.annotationSet(4)} variant="expanded" onopen={noop} /></div>
      <div class="sg__col sg__inline"><AnnotationMargin annotations={fx.annotationSet(10)} max={5} onopen={noop} /></div>
    </div>
    <h3>Long labels (wide column)</h3>
    <div class="sg__col" style:width="var(--margin-width-wide)"><AnnotationMargin annotations={fx.longLabelAnnotations} variant="expanded" onopen={noop} /></div>
    <h3>File attachments (hover or focus a glyph for the name, size and Download)</h3>
    <div class="sg__col" style:width="var(--margin-width-wide)"><AnnotationMargin annotations={fx.fileAnnotations} variant="expanded" onopen={noop} ondownload={noop} /></div>
    <h3>A file dragged over a paragraph (the drop state; the menu holds Attach file…)</h3>
    {#snippet fileDrop()}
      <div class="sg__wide">
        <ol class="block-stack" aria-label="File drop specimen">
          <li class="block-stack__item is-drop-file">
            <Block id="file-drop" title="Drop target" body="Dropping files here attaches them to this paragraph." onbody={noop} ontitle={noop} onhide={noop} onnew={noop} onindent={noop} onmove={noop} onattach={noop} />
          </li>
        </ol>
      </div>
    {/snippet}
    {@render gated(fileDrop)}
    <h3>Paragraphs with 0, 1, 4 and 10 annotations (wide margin)</h3>
    {#snippet annotated()}
      <div class="sg__wide">
        <BlockStack items={fx.annotatedItems} source="styleguide-annotated" ondrop={noop} label="Annotated paragraphs">
          {#snippet row(item, handle)}
            <Block id={item.id} title={`${item.id.slice(3)} annotations`} body="A paragraph with its margin." {handle} onbody={noop} ontitle={noop} onhide={noop} onnew={noop} onindent={noop} onmove={noop}>
              {#snippet margin()}
                <AnnotationMargin annotations={fx.annotationSet(Number(item.id.slice(3)))} variant="expanded" onopen={noop} />
              {/snippet}
            </Block>
          {/snippet}
        </BlockStack>
      </div>
    {/snippet}
    {@render gated(annotated)}
    <h3>Comment threads</h3>
    {#snippet threads()}
      <div class="sg__grid">
        <div><h3>Empty</h3><CommentThread onadd={noop} /></div>
        <div><h3>With a close control</h3><CommentThread comments={fx.comments} onadd={noop} onclose={noop} /></div>
        <div><h3>Needs a name</h3><CommentThread needsName onadd={noop} /></div>
        <div><h3>Long agent review plus short replies</h3><CommentThread comments={fx.reviewThread} onadd={noop} /></div>
        <div><h3>25 comments (earlier collapsed)</h3><CommentThread comments={fx.manyComments} onadd={noop} /></div>
        <div><h3>Grouped same-author runs</h3><CommentThread comments={fx.runComments} onadd={noop} /></div>
        <div><h3>Markdown, and inert HTML</h3><CommentThread comments={fx.markdownComments} onadd={noop} /></div>
        <div><h3>Proposed links: none answered, ticked, denied</h3><LinkProposals proposals={fx.proposals} me={fx.human.id} onanswer={noop} /></div>
        <div><h3>Proposed links, no session actor (read only)</h3><LinkProposals proposals={fx.proposals} onanswer={noop} /></div>
        <div><h3>Agents and a human</h3><CommentThread comments={fx.comments} onadd={noop} /></div>
        <div><h3>Kinds, a filter and tasks (open, done, rejected), with a kind picker</h3><CommentThread comments={fx.kindComments} kinds onadd={noop} onrespond={noop} /></div>
        <div><h3>Kinds and tasks, no session actor (states shown, no task controls)</h3><CommentThread comments={fx.kindComments} needsName onadd={noop} /></div>
      </div>
    {/snippet}
    {@render gated(threads)}
  </section>

  <section id="paragraph">
    <h2>Paragraph</h2>
    <h3>A member of another document kind (ADR-033): its other fields under the body</h3>
    {#snippet beat()}
    <Block id="beat" title="Worked example" body="Here is one decision, written down the way the group agreed it." onbody={noop} ontitle={noop} onhide={noop} onnew={noop} onindent={noop} onmove={noop}>
      {#snippet count()}
        <MemberFields oncommit={noop} fields={[
          { name: "shown", label: "Shown", value: "The finished record, highlighted line by line", hint: "brief" },
          { name: "seconds", label: "Seconds", value: "45", hint: "seconds" },
          { name: "job", label: "Job", value: "", hint: "brief" },
        ]} />
      {/snippet}
    </Block>
    {/snippet}
    {@render gated(beat)}
    <BlockStack items={fx.stackItems} source="styleguide" ondrop={noop} label="Specimen paragraphs">
      {#snippet row(item, handle)}
        {@const t = fx.stackText[item.id]}
        {#snippet block()}
          <Block
            id={item.id} title={t.title} body={t.body} {handle}
            onbody={noop} ontitle={noop} onhide={noop} onnew={noop} onindent={noop} onmove={noop}
          >
            {#snippet margin()}
              <AnnotationMargin annotations={fx.annotations.slice(0, 2)} onopen={noop} />
            {/snippet}
          </Block>
        {/snippet}
        {@render gated(block)}
      {/snippet}
    </BlockStack>
    <h3>Paragraph tool states</h3>
    <p class="sg__note">Handle and ⋯ are always visible. The strip (hide, zoom, copy link) sits inside the title row.</p>
    {#snippet specimen(label: string, t: { title: string; body: string }, cls: string, o: { hidden?: boolean } = {})}
      {#snippet one()}
        <div class={`sg__paragraph ${cls}`} data-testid="sg-paragraph-state" data-state={label}>
          <Block
            id={`sg-${label}`} number="2.1" title={t.title} body={t.body} hidden={o.hidden}
            onbody={noop} ontitle={noop} onhide={noop} onnew={noop} onindent={noop} onmove={noop}
            onzoom={noop} oncopylink={noop} onpull={noop} ondelete={noop}
          />
        </div>
      {/snippet}
      <figure class="sg__figure"><figcaption>{label}</figcaption>{@render gated(one)}</figure>
    {/snippet}
    {@render specimen("idle: handle and menu only", fx.stripText.titled, "")}
    {@render specimen("hover: strip shown", fx.stripText.titled, "sg__strip-on")}
    {@render specimen("focus: strip shown (focused body, nothing hovered)", fx.stripText.oneLine, "sg__strip-on")}
    {@render specimen("hidden paragraph", fx.stripText.titled, "sg__strip-on", { hidden: true })}
    {@render specimen("long title: the strip covers the end of it", fx.stripText.longTitle, "sg__strip-on")}
    {@render specimen("touch: menu only", fx.stripText.titled, "sg__touch")}
    <h3>Counts</h3>
    <p class="sg__note">Words and characters of the rendered text; Σ adds everything nested. Hover for the full sentence. An empty count keeps a blank row.</p>
    <div class="sg__row" data-testid="sg-counts">
      <Count count={{ words: 84, chars: 512 }} />
      <Count count={{ words: 84, chars: 512 }} subtotal={{ words: 320, chars: 1904 }} />
      <Count label="Essay" count={{ words: 4980, chars: 29870 }} />
    </div>
    {#snippet countSlot()}<Count count={{ words: 12, chars: 71 }} subtotal={{ words: 40, chars: 236 }} />{/snippet}
    {#snippet counted()}
      <div class="sg__paragraph" data-testid="sg-paragraph-count">
        <Block
          id="sg-count" title={fx.stripText.titled.title} body={fx.stripText.titled.body} count={countSlot}
          onbody={noop} ontitle={noop} onhide={noop} onnew={noop} onindent={noop} onmove={noop}
        />
      </div>
    {/snippet}
    <figure class="sg__figure"><figcaption>with a count</figcaption>{@render gated(counted)}</figure>
    <h3>Hover wins over focus: one-line paragraph under a neighbour with an open thread (live: focus A's text, hover B)</h3>
    <div class="essay-shell__page sg__page" data-testid="sg-strip-pair">
      <BlockStack items={[{ id: "p1", depth: 0 }, { id: "p2", depth: 0 }]} source="styleguide-strip" ondrop={noop} label="Strip pair">
        {#snippet row(item, handle)}
          {#snippet block()}
            <Block
              id={item.id} title={item.id === "p1" ? "Claim" : ""} body={item.id === "p1" ? "The previous paragraph has an open thread." : "A one-line paragraph."} {handle}
              onbody={noop} ontitle={noop} onhide={noop} onnew={noop} onindent={noop} onmove={noop} onzoom={noop} oncopylink={noop}
            />
            {#if item.id === "p1"}{@render gated(thread)}{/if}
          {/snippet}
          {@render gated(block)}
        {/snippet}
      </BlockStack>
    </div>
    <h3>InlineText</h3>
    <InlineText value={text} label="Specimen text" oncommit={(v) => (text = v)} />
    <h3>MarkdownText</h3>
    {@render md("Some **bold** and *italic* text.", "Specimen markdown")}
    <h3>MarkdownText, visual mode</h3>
    <p class="sg__note">mode="visual" (srs-web#749; the essay's default since srs-web#752, View > Edit as markdown turns it off): click to edit with a formatting-aware editor that loads on demand. A paragraph holding a table, an image or a rule opens as markdown source with a one-line note, text intact.</p>
    {@render md("Some **bold** and *italic* text, and a [link](https://example.com).", "Specimen visual markdown", "visual")}
    {#snippet visualEditor()}
      <VisualEditor value="Edited **visually**, saved as markdown." base="block" label="Specimen visual editor" oncommit={noop} onfallback={noop} onblur={noop} />
    {/snippet}
    <p class="sg__note">VisualEditor, mounted directly: the one Tiptap instance MarkdownText uses in visual mode, destroyed on blur, with its formatting toolbar (srs-web#751). A button takes no focus, so a click keeps the edit and the caret.</p>
    {@render gated(visualEditor)}
    {@render md("| a | b |\n|---|---|\n| 1 | 2 |", "Specimen table, opens as source", "visual")}
  </section>

  <section id="panels">
    <h2>Panels and trays</h2>
    <div class="sg__grid">
      <Panel title="Panel" aside={3}><p>Panel body.</p></Panel>
      <Panel title="Static" collapsible={false}><p>Not collapsible.</p></Panel>
    </div>
    <p>Rail components at the real inspector width (20rem) and a narrow width (15rem), with long text.</p>
    <div class="sg__rails">
      <Frame width="var(--inspector-width)" caption="Inspector 20rem">{@render rail()}</Frame>
      <Frame width="15rem" caption="Narrow 15rem">{@render rail()}</Frame>
    </div>
  </section>

  <section id="changes">
    <h2>Changes since the last save</h2>
    <p class="sg__note">ChangesPanel: what was added, changed or removed, with who made it. It renders the engine's change read and computes nothing. Opens from the "Unsaved changes" status in every shell.</p>
    <Frame width="22rem" caption="Grouped, with authors" testid="sg-changes-grouped">
      <ChangesPanel changes={{ total: 3, unsaved: true, groups: [
        { key: "added", label: "Added", items: [{ id: "a", kind: "record", title: "Paragraph on ENA contracts", by: "agent:claude" }] },
        { key: "changed", label: "Changed", items: [{ id: "b", kind: "record", title: "Opening paragraph", by: "Ana" }] },
        { key: "removed", label: "Removed", items: [{ kind: "relation", title: "Opening paragraph evidences Claim 4" }] },
      ] }} />
    </Frame>
    <Frame width="22rem" caption="The status in a toolbar: opens the list" testid="sg-changes-status">
      <UnsavedStatus />
    </Frame>
    <Frame width="22rem" caption="Empty after a save" testid="sg-changes-empty">
      <ChangesPanel changes={{ total: 0, unsaved: false, groups: [] }} />
    </Frame>
  </section>

  <section id="agents">
    <h2>Agent library</h2>
    <p>The AgentPanel: rows, never headings. Each state at the rail widths (20rem, 18rem) and a narrow width (16rem).</p>
    {#each Object.entries(fx.agentGroups) as [name, g] (name)}
      <h3>{agentGroupTitles[name]}</h3>
      <div class="sg__rails" data-testid="sg-agent-{name}">
        {#each fx.agentWidths as [width, caption] (width)}
          <Frame {width} {caption} testid="sg-agent-frame">
            {#if "pairing" in g}
              <McpConnection status="online" pairingView={{ ...g.pairing, minutes: pairingMinutesLeft(g.pairing.data.expiresAt, fx.NOW) }} onClosePair={noop} onRetryPair={noop} />
            {:else}
            <AgentPanel
              relays={g.relays} agents={g.agents} now={fx.NOW}
              onAddRelay={() => null}
              onUpdateRelay={() => null} onRemoveRelay={() => null} onSetDefault={noop}
              onConnectNew={noop} onConnect={noop} onDisconnect={noop} onForget={noop} onRename={noop} onRotate={noop} onTakeover={noop}
              pair={async () => fx.agentGroups.pairing.pairing.data}
            />
            {/if}
          </Frame>
        {/each}
      </div>
    {/each}
  </section>

  <section id="shell">
    <h2>Page frame</h2>
    <p class="sg__note">One frame for every editor: a 100dvh grid whose nav and inspector scroll themselves. At or below 720px the nav,
      and at or below 1100px the inspector, are drawers opened from the bar. Shown at 375px: both closed, the nav drawer open, the
      inspector drawer open (badge = unseen activity). The drawer is drawn statically here; the live one is a modal dialog.</p>
    <div class="sg__shells">
      {#each [["none", "Drawers closed"], ["nav", "Nav drawer open"], ["inspector", "Inspector drawer open"]] as const as [open, caption]}
        <figure class="sg__figure">
          <figcaption>{caption}</figcaption>
          <ShellSpecimen {open} />
        </figure>
      {/each}
    </div>
    <h3>Wide: the content cap, off and on</h3>
    <div class="sg__row">
      {#each [["Wide off: --content-max 46rem", "var(--content-max)"], ["Wide on: --content-max-wide 80rem", "var(--content-max-wide)"]] as [caption, cap]}
        <figure class="sg__figure" data-testid="sg-wide">
          <figcaption>{caption}</figcaption>
          <div class="sg__frame"><div class="sg__capbar" style:max-width={cap}>content</div></div>
        </figure>
      {/each}
    </div>
  </section>

  <section id="site">
    <h2>Site editor canvas</h2>
    <p class="sg__note">A website page in the site editor (ADR-029): each block's visible fields in its View's order, edited in place;
      the first field reads as the block's heading. Click a block to select it; the brief (editor-only intent) shows above a block when
      that layer is on; a group's items sit indented under it. Laid out generically in srs-web's tokens; the site's own tokens replace
      them once a Theme can be read.</p>
    <SiteSpecimen />
  </section>

  <section id="records">
    <h2>Records and map</h2>
    <p class="sg__note">Records over a repository larger than one page: grouped by type, collapsed, a count each; a group pages 50 at a time.
      With search text the list is flat and ranked, reads "N results" and shows the matching snippet. The map focuses one record: inbound
      neighbours on the left, outbound on the right, relation types in the legend and on hover or focus, labels wrapped to two lines.
      Colours are the <code>--generic-graph-*</code> tokens.</p>
    <div class="sg__shells">
      <figure class="sg__figure sg__figure--list" data-testid="sg-records-grouped">
        <figcaption>Grouped by type (no search)</figcaption>
        <RecordsView typeOptions={[]} searching={false} total={704} groups={fx.recordGroups} onOpen={noop} />
      </figure>
      <figure class="sg__figure sg__figure--list" data-testid="sg-records-searched">
        <figcaption>Searched: flat, ranked</figcaption>
        <RecordsView search="travelling form" typeOptions={[]} searching={true} total={9} hits={fx.recordSearchHits} onOpen={noop} />
      </figure>
    </div>
    <div class="sg__shells">
      <figure class="sg__figure sg__figure--map" data-testid="sg-map-focus">
        <figcaption>Focused on a record, both directions</figcaption>
        <RelationGraph view="focus" focus={fx.focusMap.focus} layout={fx.focusMap.layout} onOpen={noop} />
      </figure>
      <figure class="sg__figure sg__figure--map" data-testid="sg-map-outbound">
        <figcaption>Focused, outbound only (12 of 156 shown)</figcaption>
        <RelationGraph view="focus" focus={fx.outboundOnlyMap.focus} layout={fx.outboundOnlyMap.layout} onOpen={noop} />
      </figure>
      <figure class="sg__figure sg__figure--map" data-testid="sg-map-container">
        <figcaption>A container, first 24 members of {fx.cappedContainerMap.totalNodes} records</figcaption>
        <RelationGraph view="container" graph={fx.cappedContainerMap} onOpen={noop} />
      </figure>
    </div>
  </section>

  <section id="read">
    <h2>Read</h2>
    <p class="sg__note">The Read view (ADR-029): one column. A page is a record read through RecordProse (ADR-024), or a note's sections,
      then what its outline nests under it, in the author's order, each with its kind and first line; › marks an item that opens onto more.
      More than 15 items (a wall) come grouped, one closed group per kind, so a reader picks a group before an item.</p>
    <!-- the page's prose renders markdown through the engine, so it waits for WASM like the Lenses Focus specimens -->
    {#snippet readPages()}
    <Frame width="var(--content-max)" caption="A page: the record, then Inside" testid="sg-read-page">
        <div class="read-main"><ReadPage page={fx.readPage} href={() => "#"} onOpen={noop} /></div>
      </Frame>
      <Frame width="var(--content-max)" caption="A note page with a wall of 17 items, grouped by kind" testid="sg-read-wall">
        <div class="read-main"><ReadPage page={fx.readWall} href={() => "#"} onOpen={noop} /></div>
      </Frame>
    {/snippet}
    {@render gated(readPages)}
  </section>

  <section id="lenses">
    <h2>Lenses</h2>
    <p class="sg__note">The Lenses view (ADR-025): three panes over derived lenses. The switcher shows navigation sections as tabs and the
      rest under More lenses. Each pane has its own "Tell apart by" control ("Tell the set apart by", "Tell links apart by"). The Collection is an outline (Nesting) on the dark rail, a list told
      apart by Created by (ActorChip headings) or a table (the ADR-010 list pane). Focus reads one record through RecordProse (ADR-024), the
      set as a document with the selected block highlighted, the composition as published, or Edit in place. Context groups the record's
      own links by the engine's relation label, flat (Nothing), or inside and outside the set. The link trail is a Breadcrumb with Back.</p>
    <div class="sg__shells">
      <Frame width="var(--inspector-width)" caption="Switcher (section tabs + More) and the outline told apart by Nesting, Select on, a set of 2" testid="sg-lens-outline">
        <LensSwitcher tabs={fx.lensTabs} more={fx.lensMore} active="nav:s-case" onPick={noop} />
        <div class="nav" style="padding: var(--space-xs) 0">
          <Collection filterable data={fx.lensOutline} selectedId="c-2" expanded={new Set(["c-1"])} onDark by="nesting" byOptions={fx.lensByOptions} onBy={noop} picking checked={new Set(["c-2", "c-3"])} checkedCount={2} canShow onPicking={noop} onCheck={noop} onShowSet={noop} onClearChecks={noop} onSelect={noop} onExpand={noop} />
        </div>
      </Frame>
      <Frame width="var(--inspector-width)" caption="A list told apart by Created by: ActorChip headings with counts" testid="sg-lens-created-by">
        <Collection data={fx.lensByCreator} by="created-by" byOptions={fx.lensByOptions} onBy={noop} onSelect={noop} />
      </Frame>
      <Frame width="var(--inspector-width)" caption="Context by link type: two groups, In, Shown in" testid="sg-lens-context-link">
        <Context groups={fx.lensContextGroups} containers={fx.lensContainers} shown={fx.lensShown} onBy={noop} onPick={noop} onShow={noop} onAdd={noop} onAddAll={noop} />
      </Frame>
      <Frame width="var(--inspector-width)" caption="Context told apart by Nothing: one flat list" testid="sg-lens-context-none">
        <Context groups={fx.lensContextFlat} by="none" onBy={noop} onPick={noop} />
      </Frame>
      <Frame width="var(--inspector-width)" caption="Context told apart by inside or outside the set, with a skipped hub" testid="sg-lens-context">
        <Context groups={fx.lensContextBoundary} by="boundary" onBy={noop} onPick={noop} onAdd={noop} onAddAll={noop} checkedCount={2} skipped={[{ id: "h-1", label: "Glossary" }]} onAddSkipped={noop} />
      </Frame>
    </div>
    <Frame width="100%" caption="Board: the Collection as a table, ColumnSpec columns, grouped rows with counts" testid="sg-lens-table">
      <Collection data={fx.lensTable} mode="table" selectedId="p-3" by="nesting" byOptions={fx.lensByOptions} onBy={noop} onSelect={noop} />
    </Frame>
    <Frame width="100%" caption="Graph: edges named as Context names them (legend), a line key, dashed where they leave the set" testid="sg-lens-graph">
      <div class="lens-graph">
        <RelationGraph view="focus" focus={fx.lensGraph.focus} layout={fx.lensGraph.layout} onOpen={noop} />
      </div>
    </Frame>
    <Frame width="100%" caption="The link trail: Back and a Breadcrumb" testid="sg-lens-trail">
      <nav class="lens-trail" aria-label="Link trail">
        <Button size="sm" onclick={noop}>Back</Button>
        <Breadcrumb items={fx.lensTrail} />
      </nav>
    </Frame>
    {#snippet lensFocus()}
      <Frame width="100%" caption="Focus, Read (RecordProse)" testid="sg-lens-focus">
        <Focus data={fx.lensReading} onMode={noop} onEdit={noop} />
      </Frame>
      <Frame width="100%" caption="Focus, Document: the set as one read, the selected block highlighted" testid="sg-lens-document">
        <Focus data={fx.lensDocument} mode="document" selectedId="c-2" onMode={noop} onEdit={noop} onSelect={noop} />
      </Frame>
      <Frame width="100%" caption="Focus, As published: the composition rendered" testid="sg-lens-published">
        <Focus data={fx.lensPublished} mode="published" published onMode={noop} />
      </Frame>
      <Frame width="100%" caption="Focus, Edit in place (SectionForm)" testid="sg-lens-edit">
        <Focus data={fx.lensReading} editing onMode={noop} onEdit={noop} onSave={noop} />
      </Frame>
    {/snippet}
    {@render gated(lensFocus)}
  </section>

  <section id="method">
    <h2>Method board</h2>
    <p class="sg__note">A problem card in each status: Suggested by an agent with a persona and sources; Affirmed with a trade-off side;
      Set aside, unattributed, with a long title. The board groups by domain and cluster and filters by status (Suggested by default).</p>
    <div class="sg__grid" data-testid="sg-problem-cards">
      {#each fx.methodProblems as p (p.id)}<ProblemCard problem={p} selected={p.id === "mp1"} onopen={noop} />{/each}
    </div>
    <Frame width="100%" caption="Board, filter All">
      <MethodBoard domains={fx.methodDomains} filter="all" onopen={noop} />
    </Frame>
    <Frame width="20rem" caption="Board, narrow 20rem">
      <MethodBoard domains={fx.methodDomains} onopen={noop} />
    </Frame>
    <h3>Linked records and remedies (#541)</h3>
    <p class="sg__note">A persona, cluster or remedy named inside a problem opens in the inspector with the same decide actions as a problem.
      A remedy is listed under every problem it answers and is never copied.</p>
    <div class="stack" data-testid="sg-linked-records">
      {#each fx.methodLinks as l (l.id)}<LinkedRecord id={l.id} label={l.label} status={l.status} selected={l.id === "pc2"} onopen={noop} />{/each}
    </div>
    <Frame width="100%" caption="Remedies, full and bare">
      {#each fx.methodRemedies as r (r.id)}<RemedyCard remedy={r} onopen={noop} />{/each}
    </Frame>
    <Frame width="20rem" caption="Remedy, narrow 20rem">
      <RemedyCard remedy={fx.methodRemedies[0]} onopen={noop} />
    </Frame>
  </section>

  <section id="chooser">
    <h2>Source chooser</h2>
    <p class="sg__note">The "Open" column: one ink primary, then hairline source rows (cloud providers unconfigured here), then a link row for a read-only open.
      The input is a native <code>type=url</code>; the button stays disabled until it holds a link, and a refusal shows as an error Notice below.</p>
    <SourceChooser
      providers={fx.landingProviders(false)}
      onOpen={async () => {}}
      onOpenUrl={async () => { throw new Error("Only https:// links can be opened."); }}
    />
  </section>

  <section id="landing">
    <h2>Landing</h2>
    <p class="sg__note">The idle page (#534), after the semanticops.com design language: hairline header, left-aligned hero, two numbered sections
      that stack below 640px. Handlers are no-ops. A skin sets <code>--landing-ground-image</code> to <code>none</code> to drop the dot grid.</p>
    <h3>Section header</h3>
    <div class="stack"><SectionHeader number="01" label="Open" /><SectionHeader number="02" label="Start new" /></div>
    <h3>Source row</h3>
    <div class="stack" data-testid="sg-source-rows">
      <SourceRow icon={FolderOpen} label="Folder on this device" onclick={noop} />
      <SourceRow icon={FolderOpen} label="Open a file" hint=".srs · .srsj" onclick={noop} />
      <SourceRow icon={GitBranch} label="GitHub" busy busyLabel="Connecting…" onclick={noop} />
      <SourceRow icon={GitBranch} label="GitHub" unavailable title="GitHub is not configured" onclick={noop} />
      <SourceRow as="label" icon={FolderOpen} label="Folder (file input)" />
    </div>
    <h3>Landing frame (boot, error and migrate screens)</h3>
    <div class="sg__landing" data-testid="sg-landing-frame">
      <LandingFrame title="Update needed" standfirst="This repository uses an older SRS data model and cannot be opened as-is.">
        <p class="landing__status">Migrating updates the working copy. Nothing is saved until you press Save.</p>
        <div class="landing__actions"><Button variant="primary" onclick={noop}>Migrate and open</Button><Button onclick={noop}>Cancel</Button></div>
      </LandingFrame>
    </div>
    <h3>Landing</h3>
    <div class="sg__landing" data-testid="sg-landing-plain">
      <Landing providers={fx.landingProviders(true)} onOpen={async () => {}} onOpenUrl={async () => {}} onCreate={async () => {}} />
    </div>
    <h3>Essay home</h3>
    <div class="sg__landing" data-testid="sg-essay-home">
      {#snippet essayHome()}
        <EssayHome items={fx.essayHomeItems} onNew={noop} providers={fx.landingProviders(true)} onOpen={async () => {}} onOpenUrl={async () => {}} />
      {/snippet}
      {@render gated(essayHome)}
    </div>
    <h3>Favourites and recent</h3>
    <div class="sg__landing" data-testid="sg-recent-repos">
      <RecentRepos recent={fx.recentRepos} onOpenRecent={noop} onToggleStar={noop} onRemoveRecent={noop} />
    </div>
    <h3>Restore pending</h3>
    <div class="sg__landing" data-testid="sg-landing-restore">
      <Landing providers={fx.landingProviders(true)} onOpen={async () => {}} onOpenUrl={async () => {}} onCreate={async () => {}}>
        {#snippet notices()}
          <Notice data-specimen kind="info">Unsaved session: <strong>R1 Walkthrough Org</strong>
            <div class="landing__actions"><Button size="sm" variant="primary" onclick={noop}>Restore session</Button><Button size="sm" onclick={noop}>Discard</Button></div>
          </Notice>
        {/snippet}
      </Landing>
    </div>
    <h3>Error</h3>
    <div class="sg__landing" data-testid="sg-landing-error">
      <Landing providers={fx.landingProviders(true)} onOpen={async () => {}} onOpenUrl={async () => {}} onCreate={async () => {}}>
        {#snippet notices()}<Notice data-specimen kind="error">Could not open the file: it is not an SRS archive.</Notice>{/snippet}
      </Landing>
    </div>
    <h3>No providers configured</h3>
    <div class="sg__landing" data-testid="sg-landing-unconfigured">
      <Landing providers={fx.landingProviders(false)} onOpen={async () => {}} onCreate={async () => {}} />
    </div>
  </section>

  <section id="notices">
    <h2>Notices</h2>
    <p class="sg__note">A toast is a transient event (bottom-centre of the main column; errors are sticky), a Notice is persistent
      state, Diagnostics groups the engine's findings by identical message. Specimens are drawn statically; the button fires the real toast.</p>
    <h3>Opening a repository</h3>
    <div class="stack" data-testid="sg-load-progress">
      <LoadProgress inline phase="finding" done={1204} />
      <LoadProgress inline phase="reading" done={1234} total={5800} />
      <LoadProgress inline phase="preparing" />
    </div>
    <h3>Toast</h3>
    <div class="stack">
      <Toast data-specimen kind="info" text="Saved. Newer changes remain unsaved." testid="specimen-toast-info" />
      <Toast data-specimen kind="success" text="Link copied" testid="specimen-toast-success" />
      <Toast data-specimen kind="error" text="Could not save: the folder is read-only." testid="specimen-toast-error" />
      <Button variant="secondary" data-testid="specimen-fire-toast" onclick={() => notify({ kind: "success", key: "sg", text: "Link copied" })}>Fire toast</Button>
    </div>
    <h3>Notice</h3>
    <div class="stack">
      <Notice data-specimen kind="info" testid="specimen-notice-info">This link points to a paragraph that is no longer here.</Notice>
      <Notice data-specimen kind="warning" testid="specimen-notice-warning">2 size warnings: the document is large.</Notice>
      <Notice data-specimen kind="error" testid="specimen-notice-error" onDismiss={noop}>Could not export: the engine refused the view.</Notice>
      <Notice data-specimen kind="info" testid="specimen-notice-action" action={{ label: "Review upgrade", onAction: noop }}>essay 1.7.0 is available (installed 1.5.0).</Notice>
    </div>
    <h3>Diagnostics</h3>
    <div class="stack">
      <div data-testid="specimen-diagnostics-collapsed"><Diagnostics data-specimen variant="notice" diagnostics={fx.noticeDiagnostics} documentKey="sg-collapsed" /></div>
      <div data-testid="specimen-diagnostics-expanded"><Diagnostics data-specimen variant="notice" diagnostics={fx.noticeDiagnostics} documentKey="sg-expanded" expanded /></div>
      <div data-testid="specimen-diagnostics-panel"><Diagnostics diagnostics={fx.noticeDiagnostics} /></div>
    </div>
  </section>

  <section id="attachments">
    <h2>Attachments</h2>
    <p class="sg__note">AttachDrop takes text files by drop, paste or picker; RepoSize shows the whole repository against the browser budget, a warning only (#234). The forced states are for this page only.</p>
    <h3>AttachDrop</h3>
    <div class="stack">
      <AttachDrop data-specimen data-testid="sg-attach-idle" onfiles={noop} />
      <AttachDrop data-specimen data-testid="sg-attach-compact" compact onfiles={noop} />
      <AttachDrop data-specimen data-testid="sg-attach-over" state="over" onfiles={noop} />
      <AttachDrop data-specimen data-testid="sg-attach-busy" busy onfiles={noop} />
      <AttachDrop data-specimen data-testid="sg-attach-rejected" rejected={fx.attachRejected} onfiles={noop} />
    </div>
    <h3>RepoSize</h3>
    <div class="stack">
      <RepoSize totalBytes={2.3 * fx.MB} />
      <RepoSize totalBytes={4 * fx.MB} maxBytes={10 * fx.MB} />
      <RepoSize totalBytes={9.2 * fx.MB} maxBytes={10 * fx.MB} />
      <RepoSize totalBytes={2.3 * fx.MB} maxBytes={10 * fx.MB} pendingBytes={120 * 1024} />
    </div>
  </section>

  <section id="forms">
    <h2>Form controls</h2>
    <Frame width="100%" caption="StoredValue: a value a form or reader has no better way to show, read-only (#880)" testid="sg-stored-value">
      <StoredValue value={{ cloth: "cotton", weight: 0.4, washed: true, sizes: ["S", "M"], edge: [{ at: "hem", x: 0.12, y: 0.8 }, { at: "waist", x: 0.1 }] }} />
    </Frame>
    <div class="sg__grid">
      <Field label="Input" id="sg-input" typeHint="string" help="Helper text"><Input id="sg-input" bind:value={input} /></Field>
      <Field label="Select" id="sg-select" typeHint="select"><Select id="sg-select" bind:value={choice} options={["one", "two"]} /></Field>
      <Field label="Textarea" id="sg-area" typeHint="text" required><Textarea id="sg-area" bind:value={area} /></Field>
      <Field label="Invalid" id="sg-bad" error="This value is not allowed"><Input id="sg-bad" value="oops" /></Field>
    </div>
    <div class="sg__row" data-testid="sg-checkbox">
      <Checkbox checked>Checked</Checkbox>
      <Checkbox>Unchecked</Checkbox>
    </div>
  </section>

  <section id="dialogs">
    <h2>Dialogs</h2>
    <Modal inline title="Save to…" testid="sg-modal">
      <p>This repository is not saved yet. Choose where to keep it.</p>
      <Button variant="primary">To this device</Button>
      <Button>Dropbox</Button>
      <Button>Google Drive</Button>
      {#snippet actions()}<Button size="sm">Cancel</Button>{/snippet}
    </Modal>
    <Modal inline title="Save to GitHub" testid="sg-modal-branch">
      <p>Committing to <strong>owner/repo</strong>.</p>
      <fieldset>
        <label class="checkbox"><input type="radio" name="sg-branch" checked /><span>Commit to <code>main</code></span></label>
        <label class="checkbox"><input type="radio" name="sg-branch" /><span>Create a new branch</span></label>
      </fieldset>
      <Input placeholder="Commit message (optional)" aria-label="Commit message" />
      {#snippet actions()}
        <Button size="sm">Cancel</Button>
        <Button size="sm" variant="primary">Save</Button>
      {/snippet}
    </Modal>
    <div data-testid="sg-ui-spot" style="padding-bottom: 64px">
      <UiSpot inline rect={{ top: 0, left: 0, width: 220, height: 36 }} message="This is Layers: an outline of your essay." onclose={() => {}} />
    </div>
    {#snippet helpDialog()}
      <HelpDialog
        inline
        items={[
          { instanceId: "1", featureId: "shell.connect-ai", placement: "ui", title: "Connect your AI", summary: "This editor works with the AI you already use.", explanation: "Open **Agents**, then **Pair an agent…**." },
          { instanceId: "2", featureId: "essay.paragraphs", placement: "ui", title: "Write in paragraphs", summary: "Your essay is a list of paragraphs." },
        ]}
        featureActions={{ "shell.connect-ai": { label: "Open Agents", run: () => {} } }}
        onclose={() => {}}
      />
    {/snippet}
    <div data-testid="sg-help-dialog">{@render gated(helpDialog)}</div>
    <UpgradePlan inline testid="sg-upgrade-plan" plans={[fx.upgradePlan]} onApply={() => {}} onCancel={() => {}} />
    <div data-testid="sg-packages-dialog"><PackagesDialog inline packages={fx.installedPackagesFx} available={fx.availablePackagesFx} onUpgrade={() => {}} onClose={() => {}} /></div>
    <div data-testid="sg-install-plan"><InstallPlan inline fromAgent plan={fx.installPlanFx} onInstall={() => {}} onCancel={() => {}} /></div>
    {#snippet mergePlan()}
      <MergePlan inline help={fx.mergeHelpFx} choices={fx.mergeChoicesFx} leftOut={fx.mergeLeftOutFx} ticked={fx.mergeChoicesFx.slice(1).map((c) => c.id)} onApply={() => {}} onCancel={() => {}} />
    {/snippet}
    <div data-testid="sg-merge-plan">{@render gated(mergePlan)}</div>
  </section>
</main>
<LiveRegions />
<ToastHost />
