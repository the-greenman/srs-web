<!--
  Block — one paragraph: a narrow gutter (drag handle and one ellipsis action menu, both always visible; the menu is the only tool on touch), a hover strip of shortcut tools (hide, zoom, copy link: the `primary` paragraph actions) inside the title row, a right margin slot (`margin`),
  a small mono title above the body (InlineText) and the body in two states: rendered markdown
  (core renderMarkdown, already sanitized) until focused, then a plain-text source editor
  (`contenteditable="plaintext-only"`), or with `mode="visual"` the visual editor (srs-web#750: every
  shortcut below works in both; the editor answers the caret questions through MarkdownText's KeyApi). Hidden = collapsed in place.
  Presentation + events only; the shell commits through the engine. With `content` (an essay image
  paragraph, srs-web#765) that snippet takes the body's place in one focusable block: arrows move
  between paragraphs, Alt+Arrows move it, Ctrl/Cmd+Enter adds a paragraph after (nothing to split),
  Enter calls `onedit`.
    Ctrl/Cmd+Enter  split at the caret (at the end: new block after this one)     Alt+Arrows  move / change level
    Tab at start    indent (Shift+Tab outdent)   F2 on the handle / click title  rename
  Wraps .block (src/styles/components/block.css).
  Epic: https://github.com/the-greenman/muDemocracy.org/issues/224
-->
<script lang="ts">
  import { tick, type Snippet } from 'svelte';
  import GripVertical from '@lucide/svelte/icons/grip-vertical';
  import ActionMenu from './ActionMenu.svelte';
  import EyeToggle from './EyeToggle.svelte';
  import IconButton from './IconButton.svelte';
  import InlineText from './InlineText.svelte';
  import MarkdownText, { type KeyApi } from './MarkdownText.svelte';
  import AttachDrop from './AttachDrop.svelte';
  import type { AttachFile, AttachPolicy } from './attach-check.js';
  import Popover from './Popover.svelte';
  import { keyMove } from './dnd';
  import type { KeyMove } from './dnd';
  import { paragraphActions } from '../essay/paragraph-actions.js';

  let {
    id,
    title = '',
    number,
    body = '',
    hidden = false,
    inherited = false,
    handle = {},
    onbody,
    ontitle,
    onhide,
    onnew,
    onsplit,
    onindent,
    onmove,
    onnavigate,
    onpull,
    ondelete,
    onzoom,
    oncopylink,
    oncopyagent,
    onattach,
    attachPolicy,
    onimage,
    newName,
    onaddtype,
    onedit,
    content,
    contentLabel,
    margin,
    count,
    mode = 'source',
  }: {
    id: string;
    title?: string;
    /** Position in the document, e.g. `2.1` (srs-web#829); shown with or without a title. */
    number?: string;
    body?: string;
    hidden?: boolean;
    /** Hidden because an ancestor is hidden. */
    inherited?: boolean;
    /** Drag attributes from BlockStack, spread on the handle. */
    handle?: Record<string, unknown>;
    onbody: (value: string) => void;
    ontitle: (value: string) => void;
    onhide: (hidden: boolean) => void;
    onnew: () => void;
    /** Ctrl/Cmd+Enter mid-text: keep `before` here, `after` goes to a new block below; false = not written. Absent = always `onnew`. */
    onsplit?: (before: string, after: string) => Promise<boolean>;
    onindent: (delta: 1 | -1) => void;
    onmove: (dir: 'up' | 'down') => void;
    /** Caret left the first/last line: focus the neighbouring paragraph (the shell owns the order). */
    onnavigate?: (dir: 'prev' | 'next') => void;
    onpull?: () => void;
    ondelete?: () => void;
    onzoom?: () => void;
    oncopylink?: () => void;
    oncopyagent?: () => void;
    /** Attach files to this paragraph (paste or picker, from the menu's "Attach file…"); absent = no such action. */
    onattach?: (files: AttachFile[]) => void | Promise<void>;
    /** The repository's attachment policy, so the menu's drop checks as the tray does (#234). */
    attachPolicy?: AttachPolicy;
    /** Add an image paragraph below this one (srs-web#765); absent = no such action. */
    onimage?: () => void;
    /** What "add below" adds (a document kind's member type); absent = a paragraph. */
    newName?: string;
    /** A document kind's other member types, one "Add <name> below" each (ADR-033). */
    onaddtype?: { key: string; name: string; run: () => void }[];
    /** Edit what `content` shows (Enter on it, or the menu); absent = no such action. */
    onedit?: () => void;
    /** Shown in place of the text body, as one block (an image paragraph). */
    content?: Snippet;
    /** What `content` is, for its accessible name (e.g. the image's alt text). */
    contentLabel?: string;
    /** The one right-margin slot: comment badge, attachment glyphs. */
    margin?: Snippet;
    /** Under the body (the essay passes a Count). */
    count?: Snippet;
    /** The body editor: `source` (default) or `visual` (srs-web#749, #750; the essay's default, #752); every shortcut works in both. */
    mode?: 'source' | 'visual';
  } = $props();

  let editingTitle = $state(false);
  let attachOpen = $state(false);
  let article = $state<HTMLElement>();
  async function attach(files: AttachFile[]) {
    attachOpen = false;
    await onattach?.(files);
  }
  // Paste only works while the zone has focus: move it there when the popover opens.
  $effect(() => {
    if (attachOpen) void tick().then(() => article?.querySelector<HTMLElement>('.popover .file-drop')?.focus());
  });

  const plainArrow = (e: KeyboardEvent) =>
    (e.key === 'ArrowUp' || e.key === 'ArrowDown') && !(e.altKey || e.ctrlKey || e.metaKey || e.shiftKey);

  /** True when the caret sits on the first (up) / last (down) visual line; wrapping makes offsets useless. */
  function atEdgeLine(el: HTMLElement | undefined, up: boolean): boolean {
    const sel = getSelection();
    if (!el || !sel?.isCollapsed || !sel.rangeCount) return false;
    const box = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const caret = sel.getRangeAt(0).getClientRects()[0];
    if (!caret || !caret.height) {
      // A blank line has no rect: decide from the text. An empty body is on both edges.
      const r = document.createRange();
      const rng = sel.getRangeAt(0);
      if (up) r.setStart(el, 0), r.setEnd(rng.startContainer, rng.startOffset);
      else r.setStart(rng.endContainer, rng.endOffset), r.setEnd(el, el.childNodes.length);
      return !r.toString().includes('\n');
    }
    return up
      ? caret.top < box.top + parseFloat(cs.paddingTop) + caret.height / 2
      : caret.bottom > box.bottom - parseFloat(cs.paddingBottom) - caret.height / 2;
  }

  /** The body text before and from the caret (a selection start), or null unless both have text. */
  function caretSplit(el: HTMLElement | undefined): [string, string] | null {
    const sel = getSelection();
    if (!el || !sel?.rangeCount || !el.contains(sel.anchorNode)) return null;
    const r = sel.getRangeAt(0);
    const head = document.createRange();
    head.setStart(el, 0);
    head.setEnd(r.startContainer, r.startOffset);
    const tail = document.createRange();
    tail.setStart(r.startContainer, r.startOffset);
    tail.setEnd(el, el.childNodes.length);
    // ponytail: Range text, not innerText; fine while the plaintext-only body holds text nodes only.
    const before = head.toString().trimEnd();
    // Drop blank lines and an indent markdown ignores; four spaces (code) stay.
    const after = tail.toString().replace(/^\s*\n/, '').replace(/^ {1,3}(?=\S)/, '').trimEnd();
    return before.trim() && after.trim() ? [before, after] : null;
  }

  async function split([before, after]: [string, string], { replace, value, el }: KeyApi) {
    const whole = value ? value() : el!.innerText;
    replace(before); // the blur that follows must not commit the whole text back
    if (await onsplit!(before, after)) return;
    replace(whole); // not written: put the text back and commit it
    onbody(whole);
  }

  function applyMove(m: KeyMove) {
    if (m === 'up' || m === 'down') onmove(m);
    else onindent(m === 'in' ? 1 : -1);
  }

  /** Paragraph shortcuts, for both the rendered and the editing state of the body. */
  function bodyKeydown(e: KeyboardEvent, api: KeyApi) {
    const { flush, el, rendered } = api;
    if (rendered && plainArrow(e)) {
      e.preventDefault();
      onnavigate?.(e.key === 'ArrowUp' ? 'prev' : 'next');
      return;
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      flush();
      const cut = !rendered && onsplit && (api.split ? api.split() : caretSplit(el));
      if (cut) void split(cut, api);
      else onnew();
      return;
    }
    const m = keyMove(e);
    if (m) {
      e.preventDefault();
      flush();
      applyMove(m);
      return;
    }
    if (plainArrow(e) && (api.atEdge ? api.atEdge(e.key === 'ArrowUp') : atEdgeLine(el, e.key === 'ArrowUp'))) {
      e.preventDefault();
      flush();
      onnavigate?.(e.key === 'ArrowUp' ? 'prev' : 'next');
      return;
    }
    // Tab only indents at the very start of the block, so it never traps keyboard focus.
    if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) {
      const sel = getSelection();
      if (api.atStart ? api.atStart() : sel?.isCollapsed && sel.anchorOffset === 0) {
        e.preventDefault();
        flush();
        onindent(e.shiftKey ? -1 : 1);
      }
    }
  }

  /** Keys on the `content` block itself (not on a control inside it). */
  function contentKeydown(e: KeyboardEvent) {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' && !(e.ctrlKey || e.metaKey || e.altKey || e.shiftKey)) {
      e.preventDefault();
      onedit?.();
    } else if (e.key !== 'Tab') bodyKeydown(e, { flush: () => {}, replace: () => {}, rendered: true });
  }

  function handleKeydown(e: KeyboardEvent) {
    const m = keyMove(e);
    if (m) {
      e.preventDefault();
      applyMove(m);
    } else if (e.key === 'F2') editingTitle = true;
  }

  const shortLabel = $derived(title || 'untitled paragraph');
  // The one action list: the hover strip (its `primary` entries) and the ellipsis menu are both rendered from it.
  const actions = $derived(
    paragraphActions(
      { onnew, newName, onaddtype, onimage, onedit, onmove, onindent, onhide, onpull, ondelete, onzoom, oncopylink, oncopyagent, onrename: () => (editingTitle = true), onattach: onattach && (() => (attachOpen = true)) },
      { label: shortLabel, hidden, inherited },
    ),
  );
</script>

<article class="block" class:is-off={hidden || inherited} data-block-id={id} bind:this={article}>
  <div class="block__gutter" data-part="gutter">
    <IconButton
      class="block__handle"
      icon={GripVertical}
      data-part="handle"
      aria-roledescription="drag handle"
      label={`Move ${shortLabel}. Alt plus arrow keys reorder and change level; F2 renames.`}
      data-focus-key={`handle:${id}`}
      onkeydown={handleKeydown}
      {...handle}
    />
    <ActionMenu class="block__menu" data-part="menu" {actions} label={shortLabel} focusKey={`menu:${id}`} />
    {#if onattach}
      <Popover bind:open={attachOpen} label={`Attach files to ${shortLabel}`} anchor={article} placement="bottom-start">
        {#if attachOpen}<AttachDrop compact label="Attach text files" policy={attachPolicy} onfiles={attach} data-testid="attach-drop" />{/if}
      </Popover>
    {/if}
  </div>
  <div class="block__main" data-part="main">
    <div class="block__head" data-part="head" class:is-collapsed={!title && !editingTitle}>
      {#if number}<span class="block__number" data-part="number" data-testid="paragraph-number"><span class="sr-only">{"Paragraph "}</span>{number}</span>{/if}
      <span class="block__title" data-part="title">
        <InlineText value={title} placeholder="Add title" label="Paragraph title" oncommit={ontitle} bind:editing={editingTitle} />
      </span>
      <div class="block__strip" data-part="strip" data-testid="block-strip" role="group" aria-label={`Tools for ${shortLabel}`}>
        {#each actions.filter((a) => a.primary) as a (a.id)}
          {#if a.id === 'hide'}
            <EyeToggle {hidden} {inherited} label={shortLabel} onclick={a.run} />
          {:else if a.tool}
            <IconButton data-part="action" icon={a.icon} label={a.tool.aria} title={a.tool.title} onclick={a.run} />
          {/if}
        {/each}
      </div>
    </div>
    {#if hidden || inherited}
      <p class="block__closed">{inherited && !hidden ? 'Hidden by parent' : 'Hidden paragraph'}</p>
    {:else if content}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <div class="image-paragraph-slot" role="group" tabindex="0" aria-label={`${contentLabel ?? shortLabel}${onedit ? '. Enter edits it.' : ''}`} data-focus-key={`body:${id}`} onkeydown={contentKeydown}>
        {@render content()}
      </div>
    {:else}
      <MarkdownText
        value={body}
        base="block"
        label={`Paragraph text: ${shortLabel}`}
        focusKey={`body:${id}`}
        images={false}
        {mode}
        oncommit={onbody}
        onkeydown={bodyKeydown}
      />
    {/if}
    {#if count}<div class="block__count" data-part="count">{@render count()}</div>{/if}
  </div>
  {#if margin && !(hidden || inherited)}<div class="block__margin" data-part="margin">{@render margin()}</div>{/if}
</article>
