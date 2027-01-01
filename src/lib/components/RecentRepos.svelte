<!--
  RecentRepos — the "Favourites and recent" section of a landing page: the repositories opened lately,
  starred first (srs-web#661). Renders nothing when `recent` is empty. Presentation only (ADR-001): the
  caller owns the list and opening.
-->
<script lang="ts">
  import Star from '@lucide/svelte/icons/star';
  import X from '@lucide/svelte/icons/x';
  import GitBranch from '@lucide/svelte/icons/git-branch';
  import FileIcon from '@lucide/svelte/icons/file';
  import FolderOpen from '@lucide/svelte/icons/folder-open';
  import IconButton from './IconButton.svelte';
  import Notice from './Notice.svelte';
  import SectionHeader from './SectionHeader.svelte';
  import SourceRow from './SourceRow.svelte';
  import type { RecentRepo } from '$lib/recent-repos.js';

  let {
    recent = [],
    onOpenRecent,
    onToggleStar,
    onRemoveRecent,
    recentError = null,
    recentBusyKey = null,
  }: {
    recent?: RecentRepo[];
    onOpenRecent?: (entry: RecentRepo) => void;
    onToggleStar?: (key: string) => void;
    onRemoveRecent?: (key: string) => void;
    recentError?: string | null;
    /** Key of the entry being reopened, if any. */
    recentBusyKey?: string | null;
  } = $props();

  function recentIcon({ source }: RecentRepo) {
    if (source.kind === 'github') return GitBranch;
    return source.handle.kind === 'directory' ? FolderOpen : FileIcon;
  }

  /** "main" or "main · sub/dir" from a GitHub `owner/repo:branch:dir`; a name for something on this device. */
  function recentHint(entry: RecentRepo): string {
    if (entry.source.kind === 'device') return `${entry.source.handle.name} · on this device`;
    const [, branch = '', ...dir] = entry.source.where.split(':');
    const sub = dir.join(':');
    return sub ? `${branch} · ${sub}` : branch;
  }
</script>

{#if recent.length > 0}
  <section class="landing__section landing__recent" data-testid="recent-repos">
    <SectionHeader number="00" label="Favourites and recent" />
    {#if recentError}<Notice kind="error" testid="recent-error">{recentError}</Notice>{/if}
    <ul class="landing__recent-list">
      {#each recent as entry (entry.key)}
        <li class="landing__recent-item" data-testid="recent-item">
          <SourceRow
            icon={recentIcon(entry)}
            label={entry.label}
            hint={recentHint(entry)}
            busy={recentBusyKey === entry.key}
            disabled={recentBusyKey !== null}
            onclick={() => onOpenRecent?.(entry)}
          />
          <IconButton
            size="sm"
            icon={Star}
            label="Favourite"
            pressed={entry.starred}
            data-testid="recent-star"
            onclick={() => onToggleStar?.(entry.key)}
          />
          <IconButton
            size="sm"
            icon={X}
            label="Remove from this list"
            data-testid="recent-remove"
            onclick={() => onRemoveRecent?.(entry.key)}
          />
        </li>
      {/each}
    </ul>
  </section>
{/if}

<style>
  .landing__recent-list {
    list-style: none;
    margin: 0;
    padding: 0;
    /* The section is a grid: without this a long repository name widens the page on a phone. */
    min-width: 0;
  }
  .landing__recent-item {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
  }
  .landing__recent-item :global(.source-row) {
    flex: 1;
    min-width: 0;
  }
  .landing__recent-item :global([data-part='label']) {
    overflow-wrap: anywhere;
  }
  .landing__recent-item :global(.icon-btn[aria-pressed='true'] svg) {
    fill: currentColor;
  }
</style>
