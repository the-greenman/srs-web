/**
 * prose — how a record splits into what prose reading shows (ADR-024): the main body, secondary long
 * fields, meta chips, nested values and composites. RecordProse renders it; the Read view takes each item's first line
 * from the same body, so a page and its listing never pick different text. Pure, presentation only.
 */
import type { CompositeFormDef } from "$lib/editor/blueprint-fields.js";
import type { FieldFormDef } from "$lib/governance/types.js";
import { fieldLabel } from "$lib/labels.js";
import type { SrsRecord } from "$lib/srs-client.js";

export const str = (v: unknown) =>
  v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
/** An inline object: neither a scalar nor a list. */
export const isObject = (v: unknown): v is Record<string, unknown> =>
  v != null && typeof v === "object" && !Array.isArray(v);
/** An object, or a list that holds one: neither a chip nor a paragraph (srs-web#880). */
const isNested = (v: unknown) =>
  isObject(v) || (Array.isArray(v) && v.some((x) => typeof x === "object" && x !== null));
const has = (v: unknown) => v != null && v !== "" && !(Array.isArray(v) && v.length === 0);

export interface ProseView {
  body: string;
  secondary: { label: string; value: string }[];
  meta: { label: string; value: string }[];
  /** Values with parts of their own that are no composite list: shown whole, never dropped (srs-web#880). */
  nested: { label: string; value: unknown }[];
  tables: (CompositeFormDef & { entries: Record<string, unknown>[] })[];
}

/** The record split into what prose shows: body, secondary long fields, meta chips, nested values, composites. */
export function proseView(
  record: SrsRecord,
  fields: FieldFormDef[],
  composites: CompositeFormDef[]
): ProseView {
  const vals = record.fieldValues;
  const composite = new Set(composites.map((c) => c.name));
  const all: { name: string; label: string; valueType: string }[] =
    fields.length > 0
      ? fields
      : Object.keys(vals)
          .filter((name) => !composite.has(name))
          .map((name) => ({ name, label: fieldLabel({ name }), valueType: "string" }));
  const present = all.filter((f) => has(vals[f.name]) && vals[f.name] !== record.displayLabel);
  const nested = present.filter((f) => isNested(vals[f.name]));
  const shown = present.filter((f) => !isNested(vals[f.name]));
  // ponytail: presentation limit, no ADR-025 gap — "long" = a markdown field, a text field over 40
  // characters, any other value over 80, or a line break (a short plain-text id like "C-08" stays a
  // chip); a presentation heuristic, not a schema fact.
  // A sentence in a plain string field (over 40 characters with spaces, srs-web#669) is long too: a chip
  // is one nowrap line and would clip it. It reads as a labelled paragraph, never as the unlabelled body.
  const isSentence = (f: (typeof shown)[number]) => {
    const v = vals[f.name];
    return (
      !Array.isArray(v) &&
      f.valueType !== "markdown" &&
      f.valueType !== "text" &&
      str(v).length <= 80 &&
      str(v).length > 40 &&
      /\s/.test(str(v))
    );
  };
  const isLong = (f: (typeof shown)[number]) => {
    const v = vals[f.name];
    return (
      !Array.isArray(v) &&
      (f.valueType === "markdown" ||
        str(v).length > (f.valueType === "text" ? 40 : 80) ||
        str(v).includes("\n") ||
        isSentence(f))
    );
  };
  const long = shown.filter(isLong);
  const body = long.find((f) => f.valueType === "markdown") ?? long.find((f) => !isSentence(f));
  const meta = shown
    .filter((f) => !isLong(f))
    .flatMap((f) =>
      (Array.isArray(vals[f.name]) ? (vals[f.name] as unknown[]) : [vals[f.name]])
        .filter((x) => x != null)
        .map((x) => ({ label: f.label, value: String(x) }))
    );
  const tables = composites
    .map((c) => ({
      ...c,
      entries: (Array.isArray(vals[c.name]) ? vals[c.name] : []) as Record<string, unknown>[],
    }))
    .filter((c) => c.entries.length > 0);
  return {
    body: body ? str(vals[body.name]) : "",
    secondary: long
      .filter((f) => f !== body)
      .map((f) => ({ label: f.label, value: str(vals[f.name]) })),
    meta,
    nested: nested.map((f) => ({ label: f.label, value: vals[f.name] })),
    tables,
  };
}

/**
 * The first sentence of a text, as one plain line: markdown marks and line breaks dropped, cut at the
 * first sentence end between 20 and 200 characters, else at 180 with an ellipsis.
 */
export function firstLine(text: string): string {
  const s = text
    .replace(/[#>*`]+/g, "")
    .replace(/(^|\s)_+|_+(?=\s|$|[.,;:!?])/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  const cut = s.search(/[.!?](\s|$)/);
  if (cut >= 20 && cut < 200) return s.slice(0, cut + 1);
  return s.length > 180 ? `${s.slice(0, 180)}…` : s;
}
