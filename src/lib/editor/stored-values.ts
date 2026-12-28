/**
 * stored-values — which stored values a form's text inputs can edit (srs-web#880). Presentation only: the
 * declared type is the engine's (typeSchema), and the engine validates what is saved.
 */
import type { FieldFormDef } from "$lib/governance/types.js";

/** A value a text input cannot hold: a number, a boolean, a list, an object. A form shows it, never an empty box. */
export const isOpaque = (v: unknown): boolean => v != null && typeof v !== "string";

/**
 * Shown read-only, with no input. A field that may hold text keeps its input beside a wrongly typed value, so the
 * value can be put right; otherwise the engine would refuse every save of the record. That input is not `required`:
 * left empty, the stored value is saved back, which is right for a dependent field that holds a number.
 */
export const isLocked = (def: FieldFormDef, v: unknown): boolean =>
  isOpaque(v) && def.notText === true;
