<!--
  GenericSrsShell — repository-first SRS reader.

  It deliberately renders only engine-resolved structures: compositions,
  repository navigation, container membership, discovery results, and package
  boundaries. Package-specific editors remain optional entry points.
-->
<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import {
    getContainerOutline,
    getNote,
    getRecord,
    listContainers,
    listDocumentViews,
    renderDocumentView,
    resolveContainerView,
    repositoryId,
    repositoryNavigation,
    typeSchema,
    updateRecord,
  } from "$lib/srs-client.js";
  import type {
    ContainerSummary,
    DocumentViewSummary,
    NoteInstance,
    RepositoryNavigation,
    SrsRecord,
    SrsRepository,
    SchemaDefinition,
    UpdateRecordInput,
  } from "$lib/srs-client.js";
  import PreviewPane from "$lib/components/PreviewPane.svelte";
  import NoteProse from "../../rendering/NoteProse.svelte";
  import RecordProse from "../../rendering/RecordProse.svelte";
  import { definitionToComposites, definitionToFields } from "$lib/editor/blueprint-fields.js";
  import SectionForm from "$lib/editor/SectionForm.svelte";
  import BlueprintDocumentEditor from "$lib/editor/BlueprintDocumentEditor.svelte";
  import { blueprintForComposition, containerForComposition } from "$lib/editor/document-model.js";
  import type { BlueprintSummary } from "$lib/srs-client.js";
  import type { CompositeFormDef } from "$lib/editor/blueprint-fields.js";
  import type { FieldFormDef } from "$lib/governance/types.js";
  import type { OfferedEditor } from "$lib/editors/registry.js";
  import InstanceNotes from "$lib/InstanceNotes.svelte";
  import RecordsExplorer from "./RecordsExplorer.svelte";
  import RelationMap from "./RelationMap.svelte";
  import { plainLabel } from "$lib/labels.js";
  import AppShell from "$lib/components/AppShell.svelte";
  import Inspector from "$lib/components/Inspector.svelte";
  import InspectorTrigger from "$lib/components/InspectorTrigger.svelte";
  import Main from "$lib/components/Main.svelte";
  import Button from "$lib/components/Button.svelte";
  import Notice from "$lib/components/Notice.svelte";
  import Diagnostics from "$lib/components/Diagnostics.svelte";
  import { diagnosticsFromStrings } from "$lib/notices.svelte.js";
  import Nav from "$lib/components/Nav.svelte";
  import NavTree from "$lib/components/NavTree.svelte";
  import { type Address, parseAddress, pushAddress } from "$lib/address.js";
  import {
    ancestorsOf,
    buildStructureNodes,
    locateNode,
    type NavTreeNode,
    type StructureContainer,
    UNREACHED_ID,
  } from "$lib/nav-tree.js";
  import NavTrigger from "$lib/components/NavTrigger.svelte";
  import Toolbar from "$lib/components/Toolbar.svelte";
  import UnsavedStatus from "$lib/components/UnsavedStatus.svelte";
  import { tryRecord } from "$lib/lens/lens-data.js";
  import { BASE_GROUPS } from "$lib/components/shell-actions.js";
  import { ShellState } from "$lib/shell-context.svelte.js";
  import { genericActions } from "./toolbar-actions.js";

  interface Props {
    repo: SrsRepository;
    /** Editors offered for this repo, computed once by App (registry.availableEditors). */
    packageEditors?: OfferedEditor[];
    repoName: string;
    /** The Toolbar's displayed title (srs-web#480) — see EditorShellProps. */
    documentTitle?: string;
    onExport: () => void;
    /** Write the engine-owned current repository to the opened backend, when allowed. */
    onSave?: () => Promise<void>;
    /** Why `onSave` is undefined, shown where the Save button would be. Null when writable or unknown. */
    readOnlyReason?: string | null;
    /** Opened from a link (#471): nothing in the shell edits (no Edit fields, document editor or comments). */
    readOnly?: boolean;
    /** Document > Save a copy…; given only while `readOnly`. */
    onSaveCopy?: () => void;
    saving?: boolean;
    /** App-owned dirty state, shared with non-UI repository writers. */
    documentDirty?: boolean;
    /** Changes after mount invalidate derived browser projections of the repository. */
    documentRevision?: number;
    onOpenAnother: () => void;
    /** Opens the App-level agent dock. */
    onOpenAgents?: () => void;
    onOpenEditor?: (id: string) => void;
    /** Install an unmet editor's packages and open it; rejects with the reason it could not. */
    onInstallEditor?: (id: string) => Promise<void>;
    /** Review the upgrade of an outdated editor's packages (App plans it and shows the one upgrade dialog, #450). */
    onReviewUpgrade?: (id: string) => void;
    /** Open Document > Packages…; absent while the document is read-only. */
    onOpenPackages?: () => void;
    onOpenMerge?: () => void;
    /** Open the built-in Lenses view (ADR-022); absent = no Explore > Lenses item. */
    onOpenLenses?: () => void;
    /** Open the built-in Read view (ADR-029); absent = no Explore > Read item. */
    onOpenRead?: () => void;
    /** The parsed hash, kept by App's one popstate listener (ADR-023). Back and Forward arrive here. */
    address?: Address;
  }

  let {
    repo,
    packageEditors = [],
    repoName,
    documentTitle = repoName,
    onExport,
    onSave,
    readOnlyReason = null,
    readOnly = false,
    onSaveCopy,
    saving = false,
    documentDirty = false,
    documentRevision = 0,
    onOpenAnother,
    onOpenAgents,
    onOpenEditor,
    onInstallEditor,
    onReviewUpgrade,
    onOpenPackages,
    onOpenMerge,
    onOpenLenses,
    onOpenRead,
    address = parseAddress(location.hash),
  }: Props = $props();

  let installing = $state<string | null>(null);
  let installError = $state<{ id: string; message: string } | null>(null);

  async function install(id: string): Promise<void> {
    installing = id;
    installError = null;
    try {
      await onInstallEditor?.(id);
    } catch (e: unknown) {
      installError = { id, message: e instanceof Error ? e.message : String(e) };
    } finally {
      installing = null;
    }
  }

  type Surface = "document" | "structure" | "records" | "map";

  /** The frame's state; Wide is its one toggle (View > Wide, saved through wide.ts). */
  const shell = new ShellState({ wideEnabled: true });

  let surface = $state<Surface>("document");
  /** "Full preview" toggle for the Documents surface when a blueprint editor is shown — component state only, not remembered across compositions. */
  let showFullPreview = $state(false);
  let compositions = $state<DocumentViewSummary[]>([]);
  let containers = $state<ContainerSummary[]>([]);
  let navigation = $state<RepositoryNavigation | null>(null);
  let selectedCompositionId = $state<string | null>(null);
  let selectedContainerId = $state<string | null>(null);
  let selectedRecord = $state<SrsRecord | null>(null);
  /** The open Tier 0 note; a note is not a record, so at most one of the two is set. */
  let selectedNote = $state<NoteInstance | null>(null);
  let renderedDocument = $state<string | null>(null);
  /** The engine's findings for the rendered composition (grouped) and a thrown failure (strong, inline). */
  let documentDiagnostics = $state<string[]>([]);
  let documentError = $state<string | null>(null);
  let loadingDocument = $state(false);
  /** Open rows of the Structure tree (node ids), remembered per repository id. */
  let expandedNodeIds = $state<Set<string>>(new Set());
  /** The Structure row that is current: the exact row, in its container. */
  let selectedNodeId = $state<string | null>(null);
  const treeKey = $derived(`srs-web:nav-tree:structure:${repositoryId(repo)}`);
  /** Containers loaded on first use (outline + labels); plain, so building rows never writes state. */
  let loaded = new Map<string, StructureContainer | undefined>();
  let recordError = $state<string | null>(null);
  /** Read-only inspector field metadata for the selected record (srs-web#479). */
  let recordSchema = $state<{ fields: FieldFormDef[]; composites: CompositeFormDef[] }>({ fields: [], composites: [] });
  let editFormDef = $state<{ label: string; fields: FieldFormDef[]; composites: CompositeFormDef[] } | null>(null);
  let activeBlueprint = $state<BlueprintSummary | null>(null);
  let documentRenderRevision = $state(0);
  let editing = $state(false);
  let editSaving = $state(false);
  /** Bumped by an in-shell edit so Records and Map reload (the engine mutated in place). */
  let editRevision = $state(0);
  let editError = $state<string | null>(null);

  const activeComposition = $derived(
    compositions.find((composition) => composition.id === selectedCompositionId) ?? null,
  );
  const activeContainer = $derived(
    containers.find((container) => container.containerId === selectedContainerId) ?? null,
  );

  function message(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }

  // A mutation (documentRevision) re-runs loadCatalog: keep the user where they are.
  let catalogLoaded = false;

  function loadCatalog(): void {
    const refresh = catalogLoaded;
    catalogLoaded = true;
    try {
      compositions = listDocumentViews(repo);
      containers = listContainers(repo);
      try {
        navigation = repositoryNavigation(repo);
      } catch {
        navigation = null;
      }
      if (!refresh || !compositions.some((c) => c.id === selectedCompositionId)) {
        selectedCompositionId = compositions[0]?.id ?? null;
      }
      if (!refresh || !containers.some((c) => c.containerId === selectedContainerId)) {
        selectedContainerId = navigation?.sections[0]?.sectionContainerId ?? containers[0]?.containerId ?? null;
      }
      if (refresh) {
        if (surface === "document" && selectedCompositionId) renderPreview(selectedCompositionId);
        return;
      }
      if (expandedNodeIds.size === 0 && rootId) expandedNodeIds = new Set([`c:${rootId}`]);
      lastAddress = address;
      if (applyAddress(address)) return;
      if (selectedCompositionId) renderComposition(selectedCompositionId);
      else surface = "records";
    } catch (error: unknown) {
      documentError = message(error);
      surface = "records";
    }
  }

  function renderComposition(compositionId: string): void {
    selectedCompositionId = compositionId;
    clearRecordSelection();
    surface = "document";
    renderPreview(compositionId);
  }

  /** Render a composition's preview and resolve its blueprint, without touching selection. */
  function renderPreview(compositionId: string): void {
    loadingDocument = true;
    documentError = null;
    documentDiagnostics = [];
    try {
      const composition = compositions.find((c) => c.id === compositionId);
      const containerId = composition ? containerForComposition(repo, composition) : null;
      const result = renderDocumentView(repo, compositionId, "html", containerId);
      renderedDocument = result.rendered;
      documentDiagnostics = result.diagnostics;
    } catch (error: unknown) {
      renderedDocument = null;
      documentError = message(error);
    } finally {
      loadingDocument = false;
    }
    const composition = compositions.find((c) => c.id === compositionId) ?? null;
    activeBlueprint = composition ? blueprintForComposition(repo, composition) : null;
  }

  /** Re-render the active composition's preview after an editor mutation (BlueprintDocumentEditor). */
  function onDocumentEditorMutation(): void {
    documentRenderRevision++;
    if (selectedCompositionId) renderPreview(selectedCompositionId);
  }

  function selectContainer(containerId: string): void {
    selectedContainerId = containerId;
    clearRecordSelection();
    surface = "structure";
  }

  function openRecords(): void {
    pushAddress({});
    clearRecordSelection();
    surface = "records";
  }

  function openMap(): void {
    pushAddress({});
    surface = "map";
  }

  /**
   * At drawer width the record is in the closed inspector drawer: open it. A pick from the nav drawer
   * closes that dialog in the same click, so wait for it to settle before opening the second modal.
   */
  function showInspector(): void {
    if (!shell.inspectorDrawer) return;
    void tick().then(() => setTimeout(() => (shell.inspectorOpen = true), 0));
  }

  function openRecord(instanceId: string): void {
    try {
      clearRecordSelection();
      recordError = null;
      selectedNote = getNote(repo, instanceId);
      const record = selectedNote ? null : getRecord(repo, instanceId);
      selectedRecord = record;
      recordSchema = record ? fetchRecordSchema(record) : { fields: [], composites: [] };
      showInspector();
    } catch (error: unknown) {
      recordError = message(error);
    }
  }

  /**
   * The record type's fields and composites for the read-only inspector view, so RecordProse
   * (ADR-024) labels them and knows which are markdown (srs-web#479, #550). Best-effort: an
   * unprojectable type still shows the record, every stored value labelled by its name.
   */
  function fetchRecordSchema(record: SrsRecord): { fields: FieldFormDef[]; composites: CompositeFormDef[] } {
    try {
      const result = typeSchema(repo, record.typeId, record.typeVersion);
      const definition = result.schema as unknown as SchemaDefinition;
      if (!definition.properties) return { fields: [], composites: [] };
      return { fields: definitionToFields(definition), composites: definitionToComposites(definition) };
    } catch {
      return { fields: [], composites: [] };
    }
  }

  function clearRecordSelection(): void {
    selectedRecord = null;
    selectedNote = null;
    recordSchema = { fields: [], composites: [] };
    editing = false;
    editFormDef = null;
    editError = null;
  }

  /**
   * Open the inspector's edit form for the selected record. Uses SectionForm
   * (fields + composites) — the same form path as the blueprint document
   * editor and the guides editor (srs-web#322) — so there is no separate
   * "scalar string fields only" restriction: any type the engine can project
   * a schema for is editable here.
   */
  function beginEdit(): void {
    if (!selectedRecord || readOnly) return;
    editError = null;
    try {
      const result = typeSchema(repo, selectedRecord.typeId, selectedRecord.typeVersion);
      const definition = result.schema as unknown as SchemaDefinition;
      if (!definition.properties || Object.keys(definition.properties).length === 0) {
        throw new Error("This record type does not expose an editable field schema.");
      }
      editFormDef = {
        label: selectedRecord.typeName ?? "record",
        fields: definitionToFields(definition),
        composites: definitionToComposites(definition),
      };
      editing = true;
    } catch (error: unknown) {
      editError = message(error);
    }
  }

  function saveEdit(input: UpdateRecordInput): void {
    if (!selectedRecord) return;
    editSaving = true;
    editError = null;
    try {
      selectedRecord = updateRecord(repo, selectedRecord.instanceId, input);
      editing = false;
      editRevision++;
    } catch (error: unknown) {
      editError = message(error);
    } finally {
      editSaving = false;
    }
  }

  // The loaded WASM repository is mutated in place, so external writers need
  // this App-owned revision signal to refresh editor projections.
  let observedDocumentRevision = $state<number | null>(null);
  $effect(() => {
    if (documentRevision === observedDocumentRevision) return;
    // A mutation changed the repository: outlines are read again (the first run is only the initial load).
    if (observedDocumentRevision !== null) loaded = new Map();
    observedDocumentRevision = documentRevision;
    loadCatalog();
  });

  const rootId = $derived(
    containers.find((c) => c.containerId === navigation?.rootContainerId)?.containerId ?? containers[0]?.containerId ?? null,
  );

  /** One container's outline (order, depth, parent: the engine's), loaded once; its labels load when first read. */
  function loadContainer(containerId: string): StructureContainer | undefined {
    if (loaded.has(containerId)) return loaded.get(containerId);
    let out: StructureContainer | undefined;
    try {
      const summary = containers.find((c) => c.containerId === containerId);
      if (summary) {
        const outline = getContainerOutline(repo, containerId);
        let members: StructureContainer["members"] | undefined;
        out = {
          ...summary,
          anchorInstanceId: outline.anchorInstanceId,
          entries: outline.entries,
          get members() {
            try {
              members ??= new Map(resolveContainerView(repo, containerId).members.map((m) => [m.instanceId, m]));
            } catch {
              members = new Map();
            }
            return members;
          },
        };
      }
    } catch {
      // A container that will not load shows no rows; state is never written while rows are derived.
    }
    loaded.set(containerId, out);
    return out;
  }

  const structureNodes = $derived(buildStructureNodes(rootId, containers, loadContainer, expandedNodeIds));
  const activeStructureId = $derived(surface === "structure" ? selectedNodeId : null);

  function addressOf(node: NavTreeNode): Address {
    return node.recordId ? { instanceId: node.recordId, containerId: node.inId } : { containerId: node.containerId };
  }

  /** Make `node` current. A person's pick is pushed to the history; Back and Forward are not. */
  function activate(node: NavTreeNode, push: boolean): void {
    selectedNodeId = node.id;
    const shown = node.containerId ?? node.inId;
    if (shown) selectContainer(shown);
    if (node.recordId) openRecord(node.recordId);
    if (push) pushAddress(addressOf(node));
  }

  function selectStructureNode(node: NavTreeNode): void {
    if (node.id === UNREACHED_ID) {
      const next = new Set(expandedNodeIds);
      if (!next.delete(node.id)) next.add(node.id);
      expandedNodeIds = next;
      return;
    }
    activate(node, true);
  }

  /** The row for an instance or container, found with every branch open, and its ancestors opened. */
  function reveal(at: { instanceId?: string; containerId?: string }): NavTreeNode | undefined {
    const all = buildStructureNodes(rootId, containers, loadContainer, "all");
    const node = locateNode(all, at);
    if (node) expandedNodeIds = new Set([...expandedNodeIds, ...ancestorsOf(all, node.id)]);
    return node;
  }

  /** Show what a hash names; false when it names nothing here. */
  function applyAddress(a: Address): boolean {
    if (!a.instanceId && !a.containerId) return false;
    const node = reveal({ instanceId: a.instanceId, containerId: a.containerId });
    if (node) activate(node, false);
    else if (a.instanceId) {
      selectedNodeId = null;
      surface = "structure";
      openRecord(a.instanceId);
    } else return false;
    return true;
  }

  let lastAddress: Address | undefined;
  $effect(() => {
    const a = address;
    untrack(() => {
      if (a === lastAddress || !catalogLoaded) return;
      lastAddress = a;
      if (!applyAddress(a) && surface === "structure" && selectedCompositionId) renderComposition(selectedCompositionId);
    });
  });

  /** A record opened from the main pane or a link: mark its row (the container being shown first). */
  function openFromElsewhere(instanceId: string): void {
    openRecord(instanceId);
    if (surface !== "structure") return;
    const node = reveal({ instanceId, containerId: selectedContainerId ?? undefined });
    if (!node) return;
    selectedNodeId = node.id;
    if (node.inId && node.inId !== selectedContainerId) selectedContainerId = node.inId;
    pushAddress(addressOf(node));
  }

  onMount(loadCatalog);

  const barActions = $derived(
    genericActions(
      {
        onsave: onSave ? () => void onSave() : undefined,
        onexport: onExport,
        onsavecopy: onSaveCopy,
        onopenanother: onOpenAnother,
        onopenagents: onOpenAgents,
        onopenpackages: onOpenPackages,
        onopenmerge: onOpenMerge,
        onpreview: surface === "document" && activeBlueprint && activeComposition && !readOnly ? () => (showFullPreview = !showFullPreview) : undefined,
      },
      { shell, saving, dirty: documentDirty, fullPreview: showFullPreview },
    ),
  );
</script>

{#snippet editorButtons(testPrefix: string)}
  {#each packageEditors as { editor, unmet } (editor.id)}
    {#if onOpenEditor}
      {#if unmet}
        <button class="nav__item" data-testid="{testPrefix}-{editor.id}" title={unmet.reason} disabled>{editor.label}</button>
        <small class="generic-muted" data-testid="{testPrefix}-{editor.id}-unmet">{unmet.reason}</small>
        {#if unmet.install && onInstallEditor}
          <button class="nav__item" data-testid="{testPrefix}-{editor.id}-install" disabled={installing !== null} onclick={() => void install(editor.id)}>{installing === editor.id ? "Installing…" : `Install ${editor.label}`}</button>
        {/if}
        {#if unmet.upgrade && onReviewUpgrade}
          <button class="nav__item" data-testid="{testPrefix}-{editor.id}-upgrade" onclick={() => onReviewUpgrade(editor.id)}>Upgrade {editor.label}</button>
        {/if}
        {#if installError?.id === editor.id}
          <Notice kind="error">{installError.message}</Notice>
        {/if}
      {:else}
        <button class="nav__item" data-testid="{testPrefix}-{editor.id}" title={editor.description} onclick={() => onOpenEditor(editor.id)}>{editor.label}</button>
      {/if}
    {/if}
  {/each}
{/snippet}

{#snippet navPane()}
  <Nav repo={repoName} eyebrow="SRS repository" wordmark>
    {#snippet children()}
    <section class="nav__group" data-part="documents">
      <h2 class="nav__group-label">Documents</h2>
      {#if compositions.length === 0}
        <p class="generic-muted">No compositions declared.</p>
      {:else}
        {#each compositions as composition (composition.id)}
          <button class="nav__item" class:nav__item--active={surface === "document" && selectedCompositionId === composition.id} onclick={() => { pushAddress({}); renderComposition(composition.id); }}>
            <span>{composition.name}</span><small class="nav__item-count">{composition.namespace}</small>
          </button>
        {/each}
      {/if}
    </section>

    <section class="nav__group" data-part="structure">
      <h2 class="nav__group-label">Structure</h2>
      <NavTree
        label="Structure"
        nodes={structureNodes}
        activeId={activeStructureId}
        bind:expanded={expandedNodeIds}
        storageKey={treeKey}
        filterable
        onselect={selectStructureNode}
        testid="structure-tree"
      />
    </section>

    <section class="nav__group" data-part="explore">
      <h2 class="nav__group-label">Explore</h2>
      <!-- First, not last: Read and Lenses switch shells, Records and Map are surfaces of this one. -->
      {#if onOpenRead}<button class="nav__item" data-testid="open-read" onclick={onOpenRead}>Read</button>{/if}
      {#if onOpenLenses}<button class="nav__item" data-testid="open-lenses" onclick={onOpenLenses}>Lenses</button>{/if}
      <button class="nav__item" class:nav__item--active={surface === "records"} onclick={openRecords}>Records</button>
      <button class="nav__item" class:nav__item--active={surface === "map"} onclick={openMap}>Map</button>
    </section>

    {#if packageEditors.length > 0}
      <section class="nav__group" data-part="editors">
        <h2 class="nav__group-label">Package editors</h2>
        {@render editorButtons("package-editor")}
      </section>
    {/if}
    {/snippet}
  </Nav>
{/snippet}

{#snippet mainPane()}
  <Main>
    {#snippet bar()}
    <Toolbar title={documentTitle} actions={barActions} groups={BASE_GROUPS}>
      {#snippet lead()}<NavTrigger />{/snippet}
      {#snippet trail()}<InspectorTrigger />{/snippet}
      {#snippet status()}
        {#if documentDirty}<UnsavedStatus onOpen={openFromElsewhere} canOpen={(id) => !!tryRecord(repo, id)} />{/if}
      {/snippet}
    </Toolbar>
    {/snippet}
    <!-- The reason is a sentence: a line under the bar (wraps on a phone) rather than in the one-row bar. -->
    {#if !onSave && readOnlyReason}<Notice kind="info" testid="read-only-note">{readOnlyReason}</Notice>{/if}
    <div class="workspace">
      <div class="generic-page">
    {#if recordError && surface !== "document"}<Notice kind="error">{recordError}</Notice>{/if}
    {#if surface === "document"}
      <header>
        <p>Document</p>
        <h1>{activeComposition?.name ?? "Composition"}</h1>
      </header>
      {#if documentError}<Notice kind="error">{documentError}</Notice>{/if}
      <Diagnostics variant="notice" testid="document-diagnostics" diagnostics={diagnosticsFromStrings(documentDiagnostics)} documentKey={`${repoName}:${selectedCompositionId}`} />
      {#if activeBlueprint && activeComposition && !readOnly}
        <div class="document-editor-panel document-editor-panel--full" data-testid="document-editor-panel">
          <BlueprintDocumentEditor
            {repo}
            composition={activeComposition}
            saving={saving}
            revision={documentRenderRevision}
            onMutation={onDocumentEditorMutation}
          />
        </div>
        {#if showFullPreview}
          <div class="document-preview-panel document-preview-panel--full" data-testid="document-full-preview">
            <div class="generic-preview"><PreviewPane html={renderedDocument} loading={loadingDocument} /></div>
          </div>
        {/if}
      {:else}
        <div class="generic-preview"><PreviewPane html={renderedDocument} loading={loadingDocument} /></div>
      {/if}
    {:else if surface === "map"}
      <header>
        <p>Scoped map</p>
        <h1>{selectedRecord ? plainLabel(selectedRecord.displayLabel, "Record relations") : activeContainer ? activeContainer.title : "Repository records"}</h1>
      </header>
      {#if selectedRecord}<Button size="sm" onclick={clearRecordSelection}>Clear record focus</Button>{/if}
      <RelationMap
        {repo}
        selected={selectedRecord ? { id: selectedRecord.instanceId, label: selectedRecord.displayLabel ?? selectedRecord.instanceId.slice(0, 8) } : null}
        containerId={selectedContainerId}
        revision={documentRevision + editRevision}
        onOpen={openFromElsewhere}
      />
    {:else}
      <header>
        <p>{surface === "structure" ? "Structure" : "Explore"}</p>
        <h1>{surface === "structure" ? activeContainer?.title ?? "Container" : "Records"}</h1>
      </header>
      {#key surface === "structure" ? selectedContainerId : ""}
        <RecordsExplorer
          {repo}
          containerId={surface === "structure" ? selectedContainerId : null}
          revision={documentRevision + editRevision}
          documentKey={`${repoName}:records:${surface === "records" ? "" : selectedContainerId}`}
          onOpen={openFromElsewhere}
          onSearchAll={surface === "structure" ? openRecords : undefined}
        />
      {/key}
    {/if}
      </div>
    </div>
  </Main>
{/snippet}

{#snippet inspectorPane()}
  <Inspector label="Record">
    {#if selectedRecord}
      {#if editing && editFormDef}
        <SectionForm
          label={editFormDef.label}
          fields={editFormDef.fields}
          composites={editFormDef.composites}
          record={selectedRecord}
          onSave={saveEdit}
          onCancel={() => { editing = false; editError = null; }}
          saving={editSaving}
          saveError={editError}
        />
      {:else}
        <header class="generic-inspector-head">
          <p>Record</p>
          <span>{selectedRecord.typeNamespace}/{selectedRecord.typeName}</span>
          {#if !readOnly}<button class="generic-edit" disabled={saving} onclick={beginEdit}>Edit fields</button>{/if}
          {#if editError}<Notice kind="error" testid="generic-edit-error">{editError}</Notice>{/if}
        </header>
        <RecordProse record={selectedRecord} fields={recordSchema.fields} composites={recordSchema.composites} heading="h2" />
        {#key selectedRecord.instanceId}
          {#if !readOnly}<InstanceNotes {repo} instanceId={selectedRecord.instanceId} revision={documentRevision} heading />{/if}
        {/key}
      {/if}
    {:else if selectedNote}
      <header class="generic-inspector-head"><p>Note</p></header>
      <NoteProse note={selectedNote} title={selectedNote.title ?? "Untitled note"} />
      {#key selectedNote.instanceId}
        {#if !readOnly}<InstanceNotes {repo} instanceId={selectedNote.instanceId} revision={documentRevision} heading />{/if}
      {/key}
    {:else}
      <p class="generic-muted">Select a record to inspect its fields and relations.</p>
    {/if}
  </Inspector>
{/snippet}

<div class="generic-shell" data-testid="generic-srs-shell">
  <AppShell {shell} nav={navPane} main={mainPane} inspector={inspectorPane} navLabel="Repository navigation" inspectorLabel="Record" />
</div>

