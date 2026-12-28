<!--
  StoredValue — any stored value, read-only: a scalar as text, a list of scalars one per line, an object
  as label/value pairs, a list of objects as a table, nested to any depth. For a value a reader or a form
  has no better way to show, so that nothing stored is hidden (srs-web#880). It knows no type by name.
  Wraps .stored-value (src/styles/components/stored-value.css). Parts: pairs, table, list.
-->
<script lang="ts">
  import { fieldLabel } from "$lib/labels.js";
  import { isObject } from "$lib/prose.js";

  let { value }: { value: unknown } = $props();

  /** The columns of a list of objects: every name used, in the order first met. */
  const columns = (rows: Record<string, unknown>[]) => [...new Set(rows.flatMap((r) => Object.keys(r)))];
</script>

{#snippet show(v: unknown)}
  {#if Array.isArray(v)}
    {#if v.length > 0 && v.every(isObject)}
      {@const names = columns(v)}
      <table class="stored-value__table" data-part="table">
        <thead><tr>{#each names as n (n)}<th>{fieldLabel({ name: n })}</th>{/each}</tr></thead>
        <tbody>
          {#each v as row, i (i)}
            <tr>{#each names as n (n)}<td>{@render show(row[n])}</td>{/each}</tr>
          {/each}
        </tbody>
      </table>
    {:else}
      <ul class="stored-value__list" data-part="list">
        {#each v as item, i (i)}<li>{@render show(item)}</li>{/each}
      </ul>
    {/if}
  {:else if isObject(v)}
    <dl class="stored-value__pairs" data-part="pairs">
      {#each Object.entries(v) as [name, item] (name)}
        <dt>{fieldLabel({ name })}</dt>
        <dd>{@render show(item)}</dd>
      {/each}
    </dl>
  {:else if v != null}{String(v)}{/if}
{/snippet}

<div class="stored-value" data-testid="stored-value">{@render show(value)}</div>
