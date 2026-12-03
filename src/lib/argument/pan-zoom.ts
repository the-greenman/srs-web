/**
 * pan-zoom — drag, pinch and wheel on one element, kept as a translate + scale (srs-web#845). Headless
 * (ADR-027): it listens on the element it is given and reports a View; the screen applies the transform.
 * A tap that did not move is reported with its target, and a second tap on the same target soon after
 * as a double tap. Pointers that start on a control (button, link, field) are left to that control.
 * ponytail: no inertia or animated transitions; add a library if the touch feel needs them.
 */
export interface View {
  x: number;
  y: number;
  k: number;
}
export const MIN_SCALE = 0.15;
export const MAX_SCALE = 3;
/** Movement under this many CSS pixels is still a tap. */
const SLOP = 6;
const DOUBLE_MS = 350;
const CONTROL = "button, a, input, textarea, select, [data-no-pan]";

const clamp = (k: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, k));

/** The view scaled by `f` about the point `(px, py)` (element coordinates), which stays where it is. */
export function zoomAbout(v: View, f: number, px: number, py: number): View {
  const k = clamp(v.k * f);
  const r = k / v.k;
  return { k, x: px - (px - v.x) * r, y: py - (py - v.y) * r };
}

/** The view moved so that `target`'s centre sits at the centre of `frame` (both client rects). */
export function centreOn(v: View, frame: DOMRect, target: DOMRect): View {
  return {
    ...v,
    x: v.x + (frame.left + frame.width / 2) - (target.left + target.width / 2),
    y: v.y + (frame.top + frame.height / 2) - (target.top + target.height / 2),
  };
}

/**
 * The view that frames `target` (a client rect) in `frame`: centred, scaled so it fills `share` of the
 * frame, never above `maxK`, so a walk-through stage is shown large enough to read across a room.
 */
export function frameOn(v: View, frame: DOMRect, target: DOMRect, share = 0.85, maxK = 1): View {
  const cx = (target.left + target.width / 2 - frame.left - v.x) / v.k;
  const cy = (target.top + target.height / 2 - frame.top - v.y) / v.k;
  const w = Math.max(target.width / v.k, 1);
  const h = Math.max(target.height / v.k, 1);
  const k = clamp(Math.min(maxK, (frame.width * share) / w, (frame.height * share) / h));
  return { k, x: frame.width / 2 - cx * k, y: frame.height / 2 - cy * k };
}

/**
 * The view that fits content of `w` × `h` (unscaled) inside `frame`, centred, never above scale 1.
 * `widthOnly` fits the width alone and starts at the top: tall content stays readable and is dragged.
 */
export function fit(
  frame: { width: number; height: number },
  w: number,
  h: number,
  pad = 24,
  widthOnly = false
): View {
  const across = (frame.width - 2 * pad) / Math.max(w, 1);
  const k = clamp(
    Math.min(1, across, widthOnly ? across : (frame.height - 2 * pad) / Math.max(h, 1))
  );
  const y = (frame.height - h * k) / 2;
  return { k, x: (frame.width - w * k) / 2, y: widthOnly ? Math.max(pad, y) : y };
}

/** Attach the gestures; returns the detach function. */
export function panZoom(
  el: HTMLElement,
  view: () => View,
  set: (v: View) => void,
  onTap: (target: Element | null, double: boolean) => void
): () => void {
  const pts = new Map<number, { x: number; y: number }>();
  let downTarget: Element | null = null;
  let moved = 0;
  /** A second finger came down: the gesture is a pinch, never a tap. */
  let multi = false;
  let last: { target: Element | null; at: number } | null = null;
  const local = (e: { clientX: number; clientY: number }) => {
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  function down(e: PointerEvent) {
    const t = e.target as Element | null;
    if (t?.closest(CONTROL)) return;
    el.setPointerCapture(e.pointerId);
    if (pts.size === 0) {
      downTarget = t;
      moved = 0;
      multi = false;
    }
    pts.set(e.pointerId, local(e));
    if (pts.size > 1) multi = true;
  }
  function move(e: PointerEvent) {
    const prev = pts.get(e.pointerId);
    if (!prev) return;
    const p = local(e);
    if (pts.size === 1) {
      moved += Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y);
      const v = view();
      set({ ...v, x: v.x + p.x - prev.x, y: v.y + p.y - prev.y });
    } else if (pts.size === 2) {
      const other = [...pts].find(([id]) => id !== e.pointerId)?.[1];
      if (!other) return;
      const before = Math.hypot(prev.x - other.x, prev.y - other.y) || 1;
      const after = Math.hypot(p.x - other.x, p.y - other.y);
      const mid = { x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 };
      const pan = { x: (p.x - prev.x) / 2, y: (p.y - prev.y) / 2 };
      const v = zoomAbout(view(), after / before, mid.x, mid.y);
      set({ ...v, x: v.x + pan.x, y: v.y + pan.y });
      moved += SLOP; // a pinch is never a tap
    }
    pts.set(e.pointerId, p);
  }
  function up(e: PointerEvent) {
    if (!pts.delete(e.pointerId)) return;
    if (pts.size > 0 || moved > SLOP || multi) return;
    const now = e.timeStamp;
    // The same card counts, whichever part of it was tapped.
    const target = downTarget?.closest("[data-block-id]") ?? downTarget;
    const double = !!last && last.target === target && now - last.at < DOUBLE_MS;
    last = double ? null : { target, at: now };
    onTap(downTarget, double);
  }
  function wheel(e: WheelEvent) {
    e.preventDefault();
    const p = local(e);
    // Trackpad pinch arrives as ctrl+wheel with small deltas; a mouse wheel as larger ones.
    set(zoomAbout(view(), Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), p.x, p.y));
  }
  const cancel = (e: PointerEvent) => pts.delete(e.pointerId);

  el.addEventListener("pointerdown", down);
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", cancel);
  el.addEventListener("wheel", wheel, { passive: false });
  return () => {
    el.removeEventListener("pointerdown", down);
    el.removeEventListener("pointermove", move);
    el.removeEventListener("pointerup", up);
    el.removeEventListener("pointercancel", cancel);
    el.removeEventListener("wheel", wheel);
  };
}
