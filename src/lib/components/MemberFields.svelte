<!--
  MemberFields — the other fields of one outline member (ADR-033): a beat's shown, guide, seconds and
  job under its spoken words. Each is edited in place; `brief` fields read muted, as editor-only notes.
  Presentation + events only; the shell writes the value. Wraps .member-fields (member-fields.css).
-->
<script lang="ts">
  import InlineText from "./InlineText.svelte";

  export interface MemberField {
    name: string;
    label: string;
    value: string;
    hint?: string;
  }

  let {
    fields,
    readonly = false,
    oncommit,
  }: {
    fields: MemberField[];
    readonly?: boolean;
    oncommit: (name: string, value: string) => void;
  } = $props();
</script>

{#if fields.length}
  <dl class="member-fields">
    {#each fields as f (f.name)}
      <div class="member-fields__row" class:member-fields__row--brief={f.hint === "brief"}>
        <dt>{f.label}</dt>
        <dd>
          {#if readonly}
            {f.value || "—"}
          {:else}
            <InlineText value={f.value} placeholder="—" label={f.label} oncommit={(v) => oncommit(f.name, v)} />
          {/if}
        </dd>
      </div>
    {/each}
  </dl>
{/if}
