<!--
  SectionForm — composite-aware create/edit form for guide section records.

  Renders flat fields (like RecordForm) plus composite-range list fields
  (RFC-039): `fieldValues[name]` is an array of sub-field-name-keyed objects,
  edited as repeatable entry sub-forms driven by the projected schema's
  `items.properties`. Table composites (sub-fields `columns: string[]` and
  `rows: [{cells: string[]}]` — real lists, RFC-036) get a grid editor;
  other composites (e.g. term/body items) get entry rows.

  ADR-001: zero SRS semantics in TypeScript — the field/composite structure
  comes from the schema; values round-trip verbatim through the SRS store.
-->
<script lang="ts">
  import type { SrsRecord, CreateRecordInput, UpdateRecordInput } from "$lib/srs-client.js";
  import type { FieldFormDef } from "$lib/governance/types.js";
  import type { CompositeFormDef } from "$lib/editor/blueprint-fields.js";
  import Field from "$lib/components/Field.svelte";
  import Button from "$lib/components/Button.svelte";
  import IconButton from "$lib/components/IconButton.svelte";
  import Plus from "@lucide/svelte/icons/plus";
  import X from "@lucide/svelte/icons/x";
  import FieldInput from "$lib/components/FieldInput.svelte";
  import StoredValue from "$lib/components/StoredValue.svelte";
  import { isLocked, isOpaque } from "$lib/editor/stored-values.js";
  import SaveBar from "$lib/components/SaveBar.svelte";

  let {
    label,
    fields,
    composites,
    record = null,
    onSave,
    onCancel,
    saving = false,
    saveError = null,
  }: {
    label: string;
    fields: FieldFormDef[];
    composites: CompositeFormDef[];
    record?: SrsRecord | null;
    onSave: (input: CreateRecordInput | UpdateRecordInput) => void;
    onCancel: () => void;
    saving?: boolean;
    saveError?: string | null;
  } = $props();

  /** One composite entry: sub-field name → value (strings, string[], {cells}[]). */
  type Entry = Record<string, unknown>;

  // ---- flat field state (keyed by field name — the RFC-039 carrier key) ----
  function initialFields(): Record<string, string> {
    return Object.fromEntries(
      fields.map((f) => {
        const value = record?.fieldValues[f.name];
        if (value !== undefined) return [f.name, typeof value === "string" ? value : ""];
        // A new record defaults a select to its first option; editing never invents a value an optional field lacks (srs-web#526).
        if (f.valueType === "select" && f.options?.length && (f.required || !record)) return [f.name, f.options[0]];
        return [f.name, ""];
      })
    );
  }

  // ---- composite state: name -> entries[]; values kept structured -----------
  function initialComposites(): Record<string, Entry[]> {
    const out: Record<string, Entry[]> = {};
    for (const c of composites) {
      // $state.snapshot: the record prop may be a $state proxy (GuidesShell state);
      // structuredClone throws on proxies, and we need a detached deep copy to edit.
      const raw = $state.snapshot(record?.fieldValues[c.name]);
      out[c.name] = Array.isArray(raw) ? (raw as Entry[]) : [];
    }
    return out;
  }

  let fieldValues = $state<Record<string, string>>(initialFields());
  let compositeValues = $state<Record<string, Entry[]>>(initialComposites());

  $effect(() => {
    void record?.instanceId;
    void fields.length;
    fieldValues = initialFields();
    compositeValues = initialComposites();
  });

  // A "table" composite carries `columns` (string list) + `rows` ({cells} list).
  // ponytail: name-shape heuristic replaces the retired x-srs-composite-renderer
  // marker; upgrade to reading the view's RFC-036 compositeRenderer binding when
  // a schema/binding surface exposes it to the editor.
  function isTable(c: CompositeFormDef): boolean {
    const names = new Set(c.fields.map((f) => f.name));
    return names.has("columns") && names.has("rows");
  }

  /** String view of a sub-field value for text inputs (non-strings edit as empty). */
  function strOf(entry: Entry, name: string): string {
    const v = entry[name];
    return typeof v === "string" ? v : "";
  }

  // The value an entry held before text was typed over it: shown beside the input, and put back when the text is cleared.
  const replaced = new WeakMap<Entry, Entry>();
  const storedOf = (entry: Entry, name: string): unknown => (isOpaque(entry[name]) ? entry[name] : replaced.get(entry)?.[name]);
  function setText(entry: Entry, name: string, text: string) {
    const stored = storedOf(entry, name);
    if (isOpaque(stored)) replaced.set(entry, { ...replaced.get(entry), [name]: stored });
    entry[name] = text === "" && isOpaque(stored) ? stored : text;
  }

  function addEntry(c: CompositeFormDef) {
    compositeValues[c.name] = [...(compositeValues[c.name] ?? []), {}];
  }
  function removeEntry(c: CompositeFormDef, i: number) {
    compositeValues[c.name] = compositeValues[c.name].filter((_, idx) => idx !== i);
  }

  // ---- table grid helpers (real lists — RFC-036 shape) ---------------------
  function tableCols(entry: Entry): string[] {
    return Array.isArray(entry.columns) ? (entry.columns as string[]) : [];
  }
  function tableRows(entry: Entry): { cells: string[] }[] {
    return Array.isArray(entry.rows) ? (entry.rows as { cells: string[] }[]) : [];
  }
  function colCount(entry: Entry): number {
    const cols = tableCols(entry);
    if (cols.length) return cols.length;
    return tableRows(entry)[0]?.cells?.length ?? 2;
  }
  function addColumn(c: CompositeFormDef, i: number) {
    const entry = compositeValues[c.name][i];
    entry.columns = [...tableCols(entry), ""];
    entry.rows = tableRows(entry).map((r) => ({ cells: [...r.cells, ""] }));
  }
  function addRow(c: CompositeFormDef, i: number) {
    const entry = compositeValues[c.name][i];
    entry.rows = [...tableRows(entry), { cells: Array(colCount(entry)).fill("") }];
  }
  function removeRow(c: CompositeFormDef, i: number, ri: number) {
    const entry = compositeValues[c.name][i];
    entry.rows = tableRows(entry).filter((_, idx) => idx !== ri);
  }
  function setHeader(c: CompositeFormDef, i: number, ci: number, value: string) {
    const entry = compositeValues[c.name][i];
    const cols = [...tableCols(entry)];
    // Pad to the table's true column count (colCount falls back to row width
    // when `columns` starts empty), not just to `ci` — otherwise editing an
    // earlier header cell first collapses `columns` shorter than the rows,
    // hiding every column past the collapsed length (srs-web#266).
    const n = Math.max(colCount(entry), ci + 1);
    while (cols.length < n) cols.push("");
    cols[ci] = value;
    entry.columns = cols;
  }
  function setCell(c: CompositeFormDef, i: number, ri: number, ci: number, value: string) {
    tableRows(compositeValues[c.name][i])[ri].cells[ci] = value;
  }

  // ---- submit -------------------------------------------------------------
  function handleSubmit(e: Event) {
    e.preventDefault();
    // Build the RFC-039 name-keyed fieldValues object. Non-string original values
    // (e.g. a numeric `page`) pass through unchanged — this form cannot edit them.
    const fvs: Record<string, unknown> = {};
    for (const def of fields) {
      const strVal = fieldValues[def.name];
      const orig = record?.fieldValues[def.name];
      if (strVal === "" && isOpaque(orig)) {
        fvs[def.name] = orig;
      } else if (def.required || strVal !== "") {
        fvs[def.name] = strVal;
      }
    }
    for (const c of composites) {
      const entries = (compositeValues[c.name] ?? []).map((entry) => {
        const obj: Entry = {};
        for (const [k, v] of Object.entries(entry)) {
          if (v === "" || v == null) continue;
          if (Array.isArray(v) && v.length === 0) continue;
          obj[k] = v;
        }
        return obj;
      });
      if (entries.length > 0) fvs[c.name] = entries;
    }
    onSave({ fieldValues: fvs });
  }

  let title = $derived(record ? `Edit ${label}` : `New ${label}`);
</script>

<div class="record-form" data-testid="section-form">
  <h2 class="record-form__title">{title}</h2>
  <form onsubmit={handleSubmit} class="record-form__fields">
    {#each fields as def (def.name)}
      {@const inputId = `rf-${def.name}`}
      {@const stored = record?.fieldValues[def.name]}
      {#if isLocked(def, stored)}
        <!-- Not editable here: shown as stored and saved back unchanged (srs-web#880). -->
        <Field label={def.label} typeHint="read-only" description={def.description}>
          <StoredValue value={stored} />
        </Field>
      {:else}
        <Field label={def.label} required={def.required} description={def.description} instructions={def.instructions} id={inputId}>
          {#if isOpaque(stored)}<StoredValue value={stored} />{/if}
          <!-- Fallback: the re-init $effect runs after render, so a newly arrived field has no entry yet. -->
          <FieldInput def={def} bind:value={() => fieldValues[def.name] ?? "", (v) => { fieldValues[def.name] = v; }} id={inputId} disabled={saving} required={def.required && !isOpaque(stored)} />
        </Field>
      {/if}
    {/each}

    {#each composites as c (c.name)}
      <fieldset class="group" data-testid="group-{c.name}" data-renderer={isTable(c) ? "table" : "default"}>
        <legend class="group__legend">{c.label}</legend>

        {#if isTable(c)}
          <!-- Table grid composite renderer -->
          {#each compositeValues[c.name] ?? [] as entry, i (i)}
            <div class="table-entry" data-testid="table-entry">
              {#each c.fields.filter((f) => f.name === "subheading" || f.name === "label") as meta (meta.name)}
                <Field label={meta.label} description={meta.description} instructions={meta.instructions} id={`g-${c.name}-${i}-${meta.name}`}>
                  <FieldInput
                    def={meta}
                    bind:value={() => strOf(entry, meta.name), (v) => { entry[meta.name] = v; }}
                    id={`g-${c.name}-${i}-${meta.name}`}
                    disabled={saving}
                  />
                </Field>
              {/each}
              <table class="te-table">
                <thead>
                  <tr>
                    {#each Array(colCount(entry)) as _, ci (ci)}
                      <th>
                        <textarea
                          class="te-input"
                          data-testid="te-header"
                          rows={1}
                          oninput={(e) => setHeader(c, i, ci, e.currentTarget.value)}
                          disabled={saving}
                        >{tableCols(entry)[ci] ?? ""}</textarea>
                      </th>
                    {/each}
                    <th class="te-actions"></th>
                  </tr>
                </thead>
                <tbody>
                  {#each tableRows(entry) as row, ri (ri)}
                    <tr data-testid="te-row">
                      {#each Array(colCount(entry)) as _, ci (ci)}
                        <td>
                          <textarea
                            class="te-input"
                            data-testid="te-cell"
                            rows={2}
                            oninput={(e) => setCell(c, i, ri, ci, e.currentTarget.value)}
                            disabled={saving}
                          >{row.cells[ci] ?? ""}</textarea>
                        </td>
                      {/each}
                      <td class="te-actions">
                        <IconButton icon={X} label="Remove row" size="sm" data-testid="te-remove-row" onclick={() => removeRow(c, i, ri)} />
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
              <div class="te-controls">
                <Button type="button" size="sm" data-testid="te-add-row" onclick={() => addRow(c, i)}><Plus size={14} aria-hidden="true" /> Row</Button>
                <Button type="button" size="sm" data-testid="te-add-col" onclick={() => addColumn(c, i)}><Plus size={14} aria-hidden="true" /> Column</Button>
                <Button type="button" size="sm" variant="danger" data-testid="te-remove-table" onclick={() => removeEntry(c, i)}>Remove table</Button>
              </div>
            </div>
          {/each}
          <Button type="button" size="sm" variant="ghost" data-testid="group-add-{c.name}" onclick={() => addEntry(c)}><Plus size={14} aria-hidden="true" /> Add table</Button>
        {:else}
          <!-- Generic composite entry rows (e.g. term/body items) -->
          {#each compositeValues[c.name] ?? [] as entry, i (i)}
            <div class="group-entry" data-testid="group-entry">
              {#each c.fields as f (f.name)}
                {#if isLocked(f, entry[f.name])}
                  <Field label={f.label} typeHint="read-only" description={f.description}>
                    <StoredValue value={entry[f.name]} />
                  </Field>
                {:else}
                  <Field label={f.label} description={f.description} instructions={f.instructions} id={`g-${c.name}-${i}-${f.name}`}>
                    {#if isOpaque(storedOf(entry, f.name))}<StoredValue value={storedOf(entry, f.name)} />{/if}
                    <FieldInput
                      def={f}
                      bind:value={() => strOf(entry, f.name), (v) => setText(entry, f.name, v)}
                      id={`g-${c.name}-${i}-${f.name}`}
                      disabled={saving}
                      rows={3}
                    />
                  </Field>
                {/if}
              {/each}
              <Button type="button" size="sm" variant="danger" data-testid="group-remove-entry" onclick={() => removeEntry(c, i)}>Remove</Button>
            </div>
          {/each}
          <Button type="button" size="sm" variant="ghost" data-testid="group-add-{c.name}" onclick={() => addEntry(c)}><Plus size={14} aria-hidden="true" /> Add {c.label.toLowerCase()}</Button>
        {/if}
      </fieldset>
    {/each}

    {#if saveError}
      <p class="form-error" role="alert">{saveError}</p>
    {/if}

    <SaveBar>
      {#snippet children()}
        <Button variant="secondary" onclick={onCancel} disabled={saving}>Cancel</Button>
        <Button variant="primary" type="submit" disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
      {/snippet}
    </SaveBar>
  </form>
</div>

<style>
  .record-form {
    padding: 1.5rem;
  }
  .record-form__title {
    margin: 0 0 1.5rem;
    font-size: 1.125rem;
    font-weight: 600;
  }
  .record-form__fields {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  .group {
    border: 1px solid var(--color-line);
    border-radius: 6px;
    padding: 0.75rem 1rem 1rem;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .group__legend {
    font-size: 0.8rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--color-muted);
    padding: 0 0.4rem;
  }
  .table-entry,
  .group-entry {
    border: 1px solid var(--color-line);
    border-radius: 4px;
    padding: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }
  .te-table {
    border-collapse: collapse;
    width: 100%;
  }
  .te-table th,
  .te-table td {
    border: 1px solid var(--color-line);
    padding: 0;
    vertical-align: top;
  }
  .te-table th {
    background: var(--color-line-soft);
  }
  .te-input {
    width: 100%;
    border: none;
    padding: 0.5rem 0.6rem;
    font: inherit;
    background: transparent;
    box-sizing: border-box;
    resize: vertical;
    overflow: auto;
    display: block;
  }
  .te-input:focus {
    outline: 2px solid var(--color-focus);
    outline-offset: -2px;
  }
  .te-actions {
    border: none !important;
    width: 1.8rem;
    text-align: center;
  }
  .te-controls {
    display: flex;
    gap: 0.4rem;
  }
  .form-error {
    color: var(--color-error);
    font-size: 0.85rem;
  }
</style>
