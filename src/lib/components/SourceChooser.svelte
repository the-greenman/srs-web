<script lang="ts">
  import Notice from './Notice.svelte';
  import CornerLeftUp from "@lucide/svelte/icons/corner-left-up";
  import X from "@lucide/svelte/icons/x";
  import IconButton from "./IconButton.svelte";
  import type {
    DocumentHandle,
    StorageEntry,
    StorageProvider,
    StorageProviders,
  } from "$lib/storage/index.js";
  import {
    genericScanForSrs,
    isOpenableName,
    isSrsArchiveName,
    isSrsDocumentName,
    openLocalFile,
    canPickLocalDirectory,
    pickLocalDirectory,
    canPickLocalFile,
    pickLocalFile,
    type LocalFileHandle,
    treeFromDirectoryInput,
    type ScanMode,
    type ScanOutcome,
    StorageError,
  } from "$lib/storage/index.js";
  import Button from "./Button.svelte";
  import Input from "./Input.svelte";
  import SrsMark from "./SrsMark.svelte";
  import SourceRow from "./SourceRow.svelte";
  import { endLoad, loadProgress } from "../load-progress.svelte.js";
  import Cloud from "@lucide/svelte/icons/cloud";
  import FolderOpen from "@lucide/svelte/icons/folder-open";
  import GitBranch from "@lucide/svelte/icons/git-branch";
  import HardDrive from "@lucide/svelte/icons/hard-drive";

  interface Props {
    providers: StorageProviders;
    onOpen: (handle: DocumentHandle) => Promise<void>;
    onOpenArchive?: (bytes: Uint8Array, name: string) => Promise<void>;
    /** Read-only open of an archive link (the same path as `?open=`); throws the user-facing reason. */
    onOpenUrl?: (url: string) => Promise<void>;
    /** A file opened through the handle-capable picker, for the caller's Recent list (srs-web#663). */
    onRememberFile?: (name: string, handle: LocalFileHandle) => void | Promise<void>;
  }

  let { providers, onOpen, onOpenArchive, onOpenUrl, onRememberFile }: Props = $props();

  type Busy = "local" | "url" | "dropbox" | "google-drive" | "github";
  /** Providers that browse a folder tree in the shared modal (list + open). */
  type BrowseId = "dropbox" | "github";
  const BROWSE_LABEL: Record<BrowseId, string> = { dropbox: "Dropbox", github: "GitHub" };

  let busy = $state<Busy | null>(null);
  /** A remote row connects first, then opens what was picked. */
  const remoteBusyLabel = $derived(loadProgress.phase ? "Opening…" : "Connecting…");
  let error = $state<string | null>(null);
  let url = $state("");
  let urlValid = $state(false);

  // Provider-agnostic folder browser, shared by Dropbox and GitHub. The `path`
  // string is opaque to the modal (Dropbox: "/folder"; GitHub: "owner/repo/dir").
  let browsing = $state<BrowseId | null>(null);
  let entries = $state<StorageEntry[] | null>(null);
  let path = $state("");
  let parents = $state<string[]>([]);
  let filter = $state("");
  let showAll = $state(false);

  // Default filter (folders, repositories, and SRS-openable files — providers
  // return complete listings per ADR-018), then the case-insensitive name filter.
  const visibleEntries = $derived.by(() => {
    if (entries === null) return null;
    const relevant = showAll
      ? entries
      : entries.filter((entry) => entry.kind !== "file" || isOpenableName(entry.name));
    const needle = filter.trim().toLowerCase();
    return needle === ""
      ? relevant
      : relevant.filter((entry) => entry.name.toLowerCase().includes(needle));
  });

  // Discovery scan (ADR-018): auto after each listing, explicit via "Scan for SRS".
  // In-flight scans are ignored (not aborted) when the user navigates — `scanRun`
  // is the staleness token.
  let scanOutcome = $state<ScanOutcome | null>(null);
  let scanning = $state(false);
  let scanFailed = $state(false);
  let lastScanMode = $state<ScanMode>("auto");
  let scanRun = 0;

  // Scan results not already on screen, subject to the same name filter.
  const discoveredEntries = $derived.by(() => {
    if (!scanOutcome || entries === null) return [];
    const listedIds = new Set(entries.map((entry) => entry.id));
    const found = scanOutcome.entries.filter((entry) => !listedIds.has(entry.id));
    const needle = filter.trim().toLowerCase();
    return needle === ""
      ? found
      : found.filter((entry) =>
          (entry.displayPath ?? entry.name).toLowerCase().includes(needle)
        );
  });

  // Offer the explicit scan whenever a bigger scan could find more: auto skipped,
  // or auto stopped early. An explicit partial re-run would hit the same budgets.
  const showScanButton = $derived(
    !scanning &&
      scanOutcome !== null &&
      (scanOutcome.status === "skipped" ||
        (scanOutcome.status === "partial" && lastScanMode === "auto"))
  );

  function startScan(mode: ScanMode): void {
    const id = browsing;
    const provider = id ? browseProvider(id) : undefined;
    const seed = entries;
    if (!id || !provider || seed === null) return;
    const token = ++scanRun;
    scanning = true;
    scanFailed = false;
    lastScanMode = mode;
    const request = provider.scanForSrs
      ? provider.scanForSrs(path, mode, seed)
      : genericScanForSrs(provider, path, mode, seed);
    request.then(
      (outcome) => {
        if (token !== scanRun) return; // navigated away — stale result
        scanOutcome = outcome;
        scanning = false;
      },
      () => {
        if (token !== scanRun) return;
        scanFailed = true; // quiet degradation — scanning never blocks browsing
        scanning = false;
      }
    );
  }

  function resetScan(): void {
    scanRun += 1; // invalidate any in-flight scan
    scanOutcome = null;
    scanning = false;
    scanFailed = false;
  }

  function browseProvider(id: BrowseId): StorageProvider | undefined {
    return id === "dropbox" ? providers.dropbox : providers.github;
  }

  async function run(source: Busy, operation: () => Promise<void>): Promise<void> {
    busy = source;
    error = null;
    try {
      await operation();
    } catch (caught) {
      const code = caught instanceof StorageError
        ? caught.code
        : typeof caught === "object" && caught !== null && "code" in caught
          ? caught.code
          : null;
      if (code !== "cancelled") {
        error = caught instanceof Error ? caught.message : String(caught);
      }
    } finally {
      busy = null;
      endLoad(); // a read that failed before reaching onOpen
    }
  }

  function handleLocalFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    void run("local", () => openLocalFile(file, { onOpen, onOpenArchive }));
    input.value = "";
  }

  /** Chromium: pick a file keeping its handle, so Recent can reopen it (srs-web#663). */
  function handleRememberedFile(): void {
    void run("local", async () => {
      const picked = await pickLocalFile();
      if (!picked) return;
      await openLocalFile(picked.file, { onOpen, onOpenArchive });
      onRememberFile?.(picked.file.name, picked.handle);
    });
  }

  /** Chromium: File System Access directory picker — opens read + write (srs-web#248). */
  function handleLocalFolder(): void {
    void run("local", async () => {
      const handle = await pickLocalDirectory();
      if (handle) await onOpen(handle);
    });
  }

  /** Everywhere else: a webkitdirectory input — read-only, Export is the way back out. */
  function handleLocalFolderInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const files = input.files;
    if (!files || files.length === 0) return;
    void run("local", async () => onOpen(await treeFromDirectoryInput(files)));
    input.value = "";
  }

  /** Enter or the button; native `type=url` validity gates it, the loader's own checks answer inline. */
  function handleUrl(event: SubmitEvent): void {
    event.preventDefault();
    if (!onOpenUrl || !urlValid) return;
    void run("url", () => onOpenUrl(url.trim()));
  }

  function openBrowser(id: BrowseId): void {
    void run(id, async () => {
      const provider = browseProvider(id);
      if (!provider) return;
      await provider.authenticate();
      // Fetch before mutating view state so a failed list() leaves it untouched.
      const listed = (await provider.list?.("")) ?? [];
      browsing = id;
      path = "";
      parents = [];
      filter = "";
      showAll = false;
      entries = listed;
      resetScan();
      startScan("auto");
    });
  }

  function chooseEntry(entry: StorageEntry): void {
    const id = browsing;
    const provider = id ? browseProvider(id) : undefined;
    if (!id || !provider) return;
    if (entry.kind === "folder") {
      const nextPath = entry.path ?? "";
      void run(id, async () => {
        const listed = (await provider.list?.(nextPath)) ?? [];
        parents = [...parents, path];
        path = nextPath;
        filter = "";
        entries = listed;
        resetScan();
        startScan("auto");
      });
      return;
    }
    if (entry.kind === "repository") {
      void run(id, async () => {
        const handle = await provider.openTree?.(entry);
        if (!handle) return;
        closeBrowser();
        await onOpen(handle);
      });
      return;
    }
    void run(id, async () => {
      const handle = await provider.open(entry);
      closeBrowser();
      await onOpen(handle);
    });
  }

  function goUp(): void {
    const id = browsing;
    const provider = id ? browseProvider(id) : undefined;
    if (!id || !provider) return;
    const next = [...parents];
    const parent = next.pop() ?? "";
    void run(id, async () => {
      const listed = (await provider.list?.(parent)) ?? [];
      parents = next;
      path = parent;
      filter = "";
      entries = listed;
      resetScan();
      startScan("auto");
    });
  }

  function closeBrowser(): void {
    entries = null;
    browsing = null;
    filter = "";
    showAll = false;
    resetScan();
  }

  function openGoogleDrive(): void {
    void run("google-drive", async () => {
      const handle = await providers.googleDrive.select?.();
      if (handle) await onOpen(handle);
    });
  }
</script>

<div class="source-chooser" data-testid="source-chooser">
  <label class="btn btn--primary source-chooser__primary">
    <span>{busy === "local" ? "Opening…" : "Open a file…"}</span>
    <span data-part="hint">.srs · .srsj</span>
    <input
      id="srsj-file"
      type="file"
      accept=".srsj,.json,.srs"
      onchange={handleLocalFile}
      disabled={busy !== null}
    />
  </label>

  <div class="source-chooser__rows">
    {#if canPickLocalFile()}
      <SourceRow
        icon={FolderOpen}
        label="File on this device, remembered"
        busy={busy === "local"}
        data-testid="source-local-file-remembered"
        disabled={busy !== null}
        title="Open a .srs or .srsj file and list it under Favourites and recent"
        onclick={handleRememberedFile}
      />
    {/if}
    {#if canPickLocalDirectory()}
      <SourceRow
        icon={FolderOpen}
        label="Folder on this device"
        busy={busy === "local"}
        data-testid="source-local-folder"
        disabled={busy !== null}
        title="Open an exploded SRS repository folder from this device"
        onclick={handleLocalFolder}
      />
    {:else}
      <SourceRow
        as="label"
        icon={FolderOpen}
        label="Folder on this device"
        busy={busy === "local"}
        disabled={busy !== null}
        title="Read-only in this browser — changes must be saved via Export. Use Chrome or Edge to save back to a local folder."
      >
        {#snippet control()}
          <input
            id="srs-folder"
            type="file"
            webkitdirectory
            data-testid="source-local-folder-input"
            onchange={handleLocalFolderInput}
            disabled={busy !== null}
          />
        {/snippet}
      </SourceRow>
    {/if}

    <SourceRow
      icon={GitBranch}
      label="GitHub"
      busy={busy === "github"}
      busyLabel={remoteBusyLabel}
      data-testid="source-github"
      unavailable={!providers.github?.configured}
      disabled={busy !== null}
      title={providers.github?.configured ? "Open from GitHub" : "GitHub is not configured"}
      onclick={() => openBrowser("github")}
    />

    <SourceRow
      icon={Cloud}
      label="Dropbox"
      busy={busy === "dropbox"}
      busyLabel={remoteBusyLabel}
      data-testid="source-dropbox"
      unavailable={!providers.dropbox.configured}
      disabled={busy !== null}
      title={providers.dropbox.configured ? "Open from Dropbox" : "Dropbox is not configured"}
      onclick={() => openBrowser("dropbox")}
    />

    <SourceRow
      icon={HardDrive}
      label="Google Drive"
      busy={busy === "google-drive"}
      busyLabel={remoteBusyLabel}
      data-testid="source-google-drive"
      unavailable={!providers.googleDrive.configured}
      disabled={busy !== null}
      title={providers.googleDrive.configured ? "Open from Google Drive" : "Google Drive is not configured"}
      onclick={openGoogleDrive}
    />
  </div>

  {#if onOpenUrl}
    <form class="source-chooser__url" onsubmit={handleUrl}>
      <Input
        type="url"
        data-testid="source-url-input"
        aria-label="Link to an .srs or .srsj file"
        placeholder="https:// link to an .srs or .srsj"
        autocomplete="off"
        bind:value={url}
        oninput={(e) => (urlValid = url.trim() !== "" && e.currentTarget.validity.valid)}
        disabled={busy !== null}
      />
      <Button
        variant="secondary"
        type="submit"
        data-testid="source-url"
        disabled={!urlValid || busy !== null}
        title="Open a link read-only"
      >{busy === "url" ? "Opening…" : "Open"}</Button>
    </form>
  {/if}
</div>

{#if error}
  <Notice kind="error">{error}</Notice>
{/if}

{#if entries && browsing}
  <div class="cloud-browser" role="dialog" aria-modal="true" aria-labelledby="cloud-browser-title">
    <div class="cloud-browser__panel">
      <header class="cloud-browser__header">
        <div>
          <span class="cloud-browser__eyebrow">{BROWSE_LABEL[browsing]}</span>
          <h2 id="cloud-browser-title">Choose a repository</h2>
        </div>
        <IconButton
          class="cloud-browser__close"
          icon={X}
          label="Close browser"
          onclick={closeBrowser}
        />
      </header>

      <div class="cloud-browser__path">
        {path || (browsing === "github" ? "All repositories" : "All files")}
      </div>
      <div class="cloud-browser__controls">
        <input
          class="cloud-browser__filter"
          data-testid="cloud-browser-filter"
          type="text"
          placeholder={browsing === "github" && path === "" ? "Filter repositories…" : "Filter…"}
          bind:value={filter}
          aria-label="Filter this folder"
        />
        <label class="cloud-browser__show-all">
          <input type="checkbox" data-testid="cloud-browser-show-all" bind:checked={showAll} />
          Show all files
        </label>
      </div>
      <div class="cloud-browser__scanbar" data-testid="cloud-browser-scanbar">
        {#if scanning}
          <span class="cloud-browser__scan-status">Scanning subfolders…</span>
        {:else if scanFailed}
          <span class="cloud-browser__scan-status">Subfolder scan unavailable.</span>
        {:else if scanOutcome?.status === "partial"}
          <span class="cloud-browser__scan-status">Showing what was found before the scan budget ran out.</span>
        {/if}
        {#if showScanButton}
          <Button
            size="sm"
            variant="mono"
            class="cloud-browser__scan-action"
            data-testid="cloud-browser-scan"
            onclick={() => startScan("explicit")}
          >Scan for SRS</Button>
        {/if}
      </div>
      <div class="cloud-browser__list">
        {#if parents.length > 0}
          <button class="cloud-browser__entry" onclick={goUp}>
            <span class="cloud-browser__kind"><CornerLeftUp size={16} aria-hidden="true" /></span>
            <span>Parent folder</span>
          </button>
        {/if}
        {#if discoveredEntries.length > 0}
          <p class="cloud-browser__section" data-testid="cloud-browser-discovered">
            Found in subfolders
          </p>
          {#each discoveredEntries as entry (entry.id)}
            <button
              class="cloud-browser__entry cloud-browser__entry--found"
              onclick={() => chooseEntry(entry)}
            >
              <span class="cloud-browser__kind">{entry.kind === "repository" ? "Repo" : isSrsArchiveName(entry.name) ? "SRS" : "SRSJ"}</span>
              <span class="cloud-browser__name">
                {#if entry.kind === "repository"}<SrsMark />{/if}
                {entry.displayPath ?? entry.name}
              </span>
            </button>
          {/each}
          <p class="cloud-browser__section">In this folder</p>
        {/if}
        {#each visibleEntries ?? [] as entry (entry.id)}
          <button class="cloud-browser__entry" onclick={() => chooseEntry(entry)}>
            <span class="cloud-browser__kind">{entry.kind === "folder" ? "Folder" : entry.kind === "repository" ? "Repo" : isSrsArchiveName(entry.name) ? "SRS" : isSrsDocumentName(entry.name) ? "SRSJ" : "File"}</span>
            <span class="cloud-browser__name">
              {#if entry.kind === "repository"}<SrsMark />{/if}
              {entry.name}
            </span>
          </button>
        {:else}
          <p class="cloud-browser__empty">
            {filter.trim() !== ""
              ? `Nothing matches “${filter.trim()}”.`
              : showAll
                ? "This folder is empty."
                : "No .srs, .srsj, or .json files in this folder."}
          </p>
        {/each}
      </div>
    </div>
  </div>
{/if}

<style>
  .cloud-browser {
    position: fixed;
    inset: 0;
    z-index: var(--z-overlay);
    display: grid;
    place-items: center;
    padding: 1rem;
    background:
      linear-gradient(135deg, color-mix(in srgb, var(--color-nav-bg) 82%, transparent), color-mix(in srgb, var(--color-text-strong) 78%, transparent)),
      repeating-linear-gradient(90deg, transparent 0 24px, color-mix(in srgb, var(--color-on-dark) 3%, transparent) 24px 25px);
  }

  .cloud-browser__panel {
    width: min(42rem, 100%);
    max-height: min(42rem, calc(100vh - 2rem));
    overflow: hidden;
    background: var(--color-bg);
    border: 1px solid var(--color-text-strong);
    box-shadow: 12px 12px 0 color-mix(in srgb, var(--color-text-strong) 25%, transparent);
  }

  .cloud-browser__header {
    display: flex;
    justify-content: space-between;
    gap: 2rem;
    padding: 1.25rem 1.5rem;
    color: var(--color-on-dark);
    background: var(--color-text-strong);
  }

  .cloud-browser__header h2 {
    margin: 0.2rem 0 0;
    font-size: 1.25rem;
  }

  .cloud-browser__eyebrow,
  .cloud-browser__kind,
  .cloud-browser__path {
    font-family: var(--font-mono);
    font-size: var(--size-xs);
    letter-spacing: var(--tracking-label);
    text-transform: uppercase;
  }

  .cloud-browser__path {
    padding: 0.75rem 1.5rem;
    border-bottom: 1px solid var(--color-line);
    color: var(--color-muted);
  }

  .cloud-browser__controls {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    border-bottom: 1px solid var(--color-line);
  }

  .cloud-browser__filter {
    flex: 1;
    min-width: 0;
    box-sizing: border-box;
    padding: 0.625rem 1.5rem;
    border: 0;
    background: var(--color-bg);
    font-family: var(--font-sans);
    font-size: 0.9rem;
  }

  .cloud-browser__show-all {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    padding-right: 1.5rem;
    white-space: nowrap;
    color: var(--color-muted);
    font-family: var(--font-mono);
    font-size: var(--size-xs);
    letter-spacing: var(--tracking-label);
    text-transform: uppercase;
    cursor: pointer;
  }

  .cloud-browser__filter:focus {
    outline: 2px solid var(--color-text-strong);
    outline-offset: -2px;
  }

  .cloud-browser__scanbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    min-height: 1.5rem;
    padding: 0.5rem 1.5rem;
    border-bottom: 1px solid var(--color-line);
  }

  .cloud-browser__scanbar:empty {
    display: none;
  }

  .cloud-browser__scan-status {
    color: var(--color-muted);
    font-family: var(--font-mono);
    font-size: var(--size-xs);
    letter-spacing: var(--tracking-label);
    text-transform: uppercase;
  }

  .cloud-browser__scanbar :global(.cloud-browser__scan-action) {
    margin-left: auto;
  }

  .cloud-browser__section {
    margin: 0;
    padding: 0.5rem 1.5rem;
    background: var(--color-line-soft);
    color: var(--color-muted);
    font-family: var(--font-mono);
    font-size: var(--size-xs);
    letter-spacing: var(--tracking-label);
    text-transform: uppercase;
  }

  .cloud-browser__entry--found {
    background: color-mix(in srgb, var(--color-line-soft) 60%, transparent);
  }

  .cloud-browser__name {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
  }

  .cloud-browser__list {
    max-height: 28rem;
    overflow: auto;
  }

  .cloud-browser__entry {
    width: 100%;
    display: grid;
    grid-template-columns: 5rem 1fr;
    gap: 1rem;
    padding: 1rem 1.5rem;
    border: 0;
    border-bottom: 1px solid var(--color-line);
    background: transparent;
    text-align: left;
    cursor: pointer;
  }

  .cloud-browser__entry:hover {
    background: var(--color-line-soft);
  }

  .cloud-browser__kind {
    color: var(--color-muted);
  }

  .cloud-browser__empty {
    padding: 2rem 1.5rem;
    color: var(--color-muted);
  }
</style>
