<!--
  NoteProse — the one component for reading a Tier 0 note as prose (sibling of RecordProse).
  The title is the heading; each section with non-blank content renders through MarkdownView,
  under a small muted label when there is more than one section. A blank section is skipped.
  Props only, no shell context, no wrapper element — renders in place of the title + sections
  markup either host (ReadPage, Focus) already had.
  Parts: title, label.
-->
<script lang="ts">
  import MarkdownView from "$lib/components/MarkdownView.svelte";
  import { humanise } from "$lib/labels.js";
  import type { NoteInstance } from "$lib/srs-client.js";

  let {
    note,
    title,
    heading = "h2",
  }: {
    note: NoteInstance;
    title: string;
    heading?: "h2" | "h3";
  } = $props();
</script>

<svelte:element this={heading} class="record-prose__title" data-part="title">{title}</svelte:element>
{#each note.sections ?? [] as s, k (k)}
  {#if s.content?.trim()}
    {#if (note.sections?.length ?? 0) > 1}<h4 class="record-prose__label" data-part="label">{s.label || humanise(s.name ?? "")}</h4>{/if}
    <MarkdownView value={s.content} />
  {/if}
{/each}
