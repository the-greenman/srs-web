<!--
  DocumentShell — the Document editor (ADR-033, srs-web#847): the essay shell driven by a document kind
  a package declares (a Composition tagged `document`).
-->
<script lang="ts">
  import type { EditorShellProps } from "$lib/editors/registry.js";
  import { findDocumentKinds } from "$lib/document-kinds.js";
  import EssayShell from "./EssayShell.svelte";

  let props: EditorShellProps = $props();
  // ponytail: the first kind only; a kind picker when a repository declares two.
  const kind = $derived(findDocumentKinds(props.repo)[0]);
</script>

{#if kind}
  {#key kind.compositionId}
    <EssayShell {...props} {kind} />
  {/key}
{:else}
  <p>No package here declares a document kind.</p>
{/if}
