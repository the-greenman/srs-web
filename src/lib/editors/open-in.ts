/**
 * open-in: which offered editors suit the record in view (srs-web#691). Headless: the registry says
 * which editors are offered and each names its `entryTypeId`; nothing here knows a repository id or a
 * type literal. An editor whose packages are unmet is never offered here (install and upgrade stay in
 * the explorer).
 */
import type { Address } from "$lib/address.js";
import type { EditorDefinition, OfferedEditor } from "./registry.js";

/** The usable editors, in registry order (what Go lists beside Explorer). */
export function usableEditors(offered: OfferedEditor[]): EditorDefinition[] {
  return offered.filter((o) => !o.unmet).map((o) => o.editor);
}

/** The usable editors whose entry type is the record's type; none for a note or an unmatched type. */
export function editorsFor(
  offered: OfferedEditor[],
  typeId: string | undefined
): EditorDefinition[] {
  return typeId ? usableEditors(offered).filter((e) => e.entryTypeId === typeId) : [];
}

/** The address that opens `editor` on `instanceId`, or undefined when the editor takes none. */
export function addressFor(editor: EditorDefinition, instanceId: string): Address | undefined {
  return editor.addressOf?.(instanceId);
}
