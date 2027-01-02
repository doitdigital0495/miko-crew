import { AS_BUILT_WORDS, DEFAULT_WORDS } from "@shared/plugins/bridge";
import { frameFontUrl, PANEL_ROOT_ID } from "@shared/plugins/frameDocument";
import revealsCss from "../../design/reveals.css?raw";
import colorsCss from "../../design/tokens/colors.css?raw";
import effectsCss from "../../design/tokens/effects.css?raw";
import fontsCss from "../../design/tokens/fonts.css?raw";
import scrollbarsCss from "../../design/tokens/scrollbars.css?raw";
import spacingCss from "../../design/tokens/spacing.css?raw";
import typographyCss from "../../design/tokens/typography.css?raw";

/**
 * The stylesheet every plugin frame carries: the design system's tokens,
 * its typefaces, and the base rules for semantic markup (docs/ui-plugins.md).
 * One stylesheet for card bodies and template mounts alike, so a frame is
 * on-brand by construction and a template styles only what is its own.
 *
 * Fonts are the phase-1 fix for the fonts-in-frames papercut: the vendored
 * `fonts.css` names its files relative to the app's stylesheet, which an
 * opaque-origin frame can neither resolve nor fetch. The frame copy points
 * the same faces at `app-frame://fonts/<file>`, which the host serves with
 * CORS from the one vendored copy (src/main/frames/). The test pins that
 * every face here names a file the directory holds.
 */

const FONT_ASSET_PREFIX = "../assets/fonts/";
const FONT_URL = /url\(\s*['"]?\.\.\/assets\/fonts\/([A-Za-z0-9._-]+)['"]?\s*\)/g;

export function frameFontFaces(css: string = fontsCss): string {
  return css.replaceAll(FONT_URL, (_match, file: string) => `url(${frameFontUrl(file)})`);
}

export function frameFontFileNames(css: string = fontsCss): string[] {
  const names: string[] = [];
  for (const match of css.matchAll(FONT_URL)) {
    const file = match[1];
    if (file && !names.includes(file)) names.push(file);
  }
  return names;
}

export function hasAppRelativeFontUrl(css: string): boolean {
  return css.includes(FONT_ASSET_PREFIX);
}

/** The block a second read of a card opens it with: an adviser's on a finding card, a critic's on a plan card. */
const OUTCOME_BLOCK = ":is(.miko-review-advice-block, .miko-plan-critique-block)";

export const FRAME_BASE_STYLE = `
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body {
    font-family: var(--font-text);
    font-size: var(--text-base);
    line-height: var(--leading-body);
    color: var(--fg-2);
    background: transparent;
    padding: var(--space-1);
  }
  h1, h2, h3, h4, h5, h6 { color: var(--fg-1); font-weight: 500; letter-spacing: var(--tracking-display); line-height: var(--leading-tight); margin: 0 0 var(--space-2); }
  h1 { font-size: var(--text-lg); }
  h2 { font-size: var(--text-md); }
  h3, h4 { font-size: var(--text-base); }
  h4 { color: var(--fg-2); }
  h5 { font-size: var(--text-sm); }
  h6 { font-size: var(--text-sm); color: var(--fg-3); }
  p, ul, ol, pre, blockquote, figure, dl, table, details { margin: 0 0 var(--space-2); }
  figcaption { font-size: var(--text-sm); color: var(--fg-3); margin-top: var(--space-1); }
  /* A quote reads as the captain's words do in the task record: a hairline at its start. */
  blockquote { padding-inline-start: var(--space-3); border-inline-start: 1px solid var(--line-1); }
  blockquote > :last-child { margin-bottom: 0; }
  /* The lit quote: the one passage a card asks the reader to notice, such as the captain's own
     message on the app's unanswered-message notice, with an optional micro label above it. */
  blockquote.miko-lit {
    position: relative; padding: var(--space-2) var(--space-3); padding-inline-start: calc(var(--space-3) + 2px);
    border: 0; background: var(--accent-dim); border-radius: var(--radius-s); color: var(--fg-1);
  }
  /* An accent edge on a rounded box is a straight bar that stops a corner's radius short of each
     end, so the corners never bend it (design skill readme, "Accent edges"). */
  blockquote.miko-lit::before {
    content: ""; position: absolute; inset-block: var(--radius-s); inset-inline-start: 0; width: 2px;
    background: var(--accent);
  }
  .miko-quote-k { display: block; font-size: var(--text-sm); color: var(--fg-3); margin-bottom: 2px; }
  /* Old and new wording of one passage (src/shared/wordingMarks.ts): side by side while each
     keeps 20rem, stacked on a narrower card; removed words struck on the danger tint, added
     words on the ok tint, the tints the crew's edit lines use. Spaces stay as written. Only a
     drawn figure, whose quotes stand in sides, is set out: one the app left as written reads
     as the author's own quotes. */
  [data-miko-wording]:has(> [data-miko-wording-side]) { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr)); gap: var(--space-2) var(--space-4); }
  [data-miko-wording-side] { min-width: 0; }
  [data-miko-wording-side] > blockquote { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  [data-miko-wording-side] :is(del, ins) { color: var(--fg-1); border-radius: var(--radius-xs); }
  [data-miko-wording-side] del { background: var(--danger-dim); text-decoration: line-through; }
  [data-miko-wording-side] ins { background: var(--ok-dim); text-decoration: none; }
  mark { color: var(--fg-1); background: var(--accent-dim); border-radius: var(--radius-xs); padding: 0 var(--space-1); }
  kbd {
    font-family: var(--font-mono); font-size: var(--text-sm); color: var(--fg-2);
    background: var(--bg-3); border: 1px solid var(--line-1); border-bottom-width: 2px;
    border-radius: var(--radius-s); padding: 0 var(--space-1);
  }
  details { border: 1px solid var(--line-1); border-radius: var(--radius-m); padding: var(--space-2) var(--space-3); }
  summary {
    display: flex; align-items: center; gap: var(--space-2); list-style: none; cursor: pointer;
    color: var(--fg-1); font-weight: 500;
  }
  summary::-webkit-details-marker { display: none; }
  summary::before {
    content: ""; flex: none; border-inline-start: 5px solid var(--fg-3);
    border-top: 4px solid transparent; border-bottom: 4px solid transparent;
    transition: transform var(--dur-fast) var(--ease-out);
  }
  summary:hover::before { border-inline-start-color: var(--fg-1); }
  details[open] > summary { margin-bottom: var(--space-2); }
  /* Right to left, the closed triangle points left, so it turns the other way to point down. */
  details[open] > summary::before { transform: rotate(90deg); }
  details[open] > summary:dir(rtl)::before { transform: rotate(-90deg); }
  details > :last-child { margin-bottom: 0; }
  svg { max-width: 100%; height: auto; color: var(--fg-2); fill: currentColor; font-family: var(--font-ui); font-size: var(--text-sm); }
  /* Inherited fill closes an open bend into a triangle. Leave intentional
     fills on paths (including arrowheads) and labels/shapes untouched. */
  svg :is(path, polyline, line):not([fill]):not([style*="fill"]) { fill: none; }
  body > svg, figure > svg, details > svg { display: block; }
  body > svg, details > svg { margin: 0 0 var(--space-2); }
  /* A diagram the bridge tagged opens in the picture viewer on a click, as a picture does (INF-3107). */
  svg[data-miko-picture] { cursor: zoom-in; }
  /* A picture never reaches past the body; one that would stand taller than
     360 px shrinks to fit 360 px, whole, letterboxed on --bg-1. A click opens
     it in the picture viewer (the bridge's image message), unless it sits in
     a control, which owns the click. */
  img {
    display: block; max-width: 100%; height: auto;
    max-height: 360px; object-fit: contain; background: var(--bg-1);
    cursor: zoom-in;
  }
  :is(a, button, summary, label, [data-miko-action]) img { cursor: inherit; }
  body > img, details > img { margin: 0 0 var(--space-2); }
  /* A group of pictures (card pictures, phase 2; layout C, lead and strip):
     <figure class="miko-pictures"> around several <img>. The first leads under
     the plain img rule, alone on its line; the rest are 88 x 60 thumbnails
     cropped to their top; five show, and past that a mono "+N" tile counts
     the ones not shown. The author's figcaption is the group's caption. All
     of it is this stylesheet, so a group a body builds from its own data:
     pictures looks the same as one the host verified. */
  .miko-pictures {
    display: flex; flex-wrap: wrap; align-items: flex-start; column-gap: var(--space-2);
    position: relative; margin: 0; counter-reset: miko-pictures-more;
  }
  .miko-pictures > img { flex: none; margin: 0 0 var(--space-2); }
  .miko-pictures > img:first-of-type { order: -2; }
  /* The line break after the lead: an empty line of its own. */
  .miko-pictures::before { content: ""; order: -1; flex: 0 0 100%; height: 0; }
  .miko-pictures > img:nth-of-type(n+2) {
    box-sizing: border-box; width: 88px; height: 60px; max-height: none;
    object-fit: cover; object-position: top;
    border: 1px solid var(--line-1); border-radius: var(--radius-s);
  }
  /* Past the fifth thumbnail a picture is not shown, but still counted and
     still read by a screen reader. */
  .miko-pictures > img:nth-of-type(n+7) {
    position: absolute; width: 1px; height: 1px; margin: 0; border: 0; overflow: hidden;
    clip-path: inset(50%); counter-increment: miko-pictures-more;
  }
  /* The tile takes what is left of the last thumbnail's line, up to a
     thumbnail's width, so it stays beside the fifth instead of wrapping. A
     click on it opens the group at the first picture it counts. */
  .miko-pictures:has(> img:nth-of-type(7))::after {
    content: "+" counter(miko-pictures-more); flex: 1 1 0; box-sizing: border-box;
    min-width: 28px; max-width: 88px; height: 60px; margin: 0 0 var(--space-2);
    display: flex; align-items: center; justify-content: center;
    font-family: var(--font-mono); font-size: var(--text-sm); color: var(--fg-1);
    background: var(--bg-1); border: 1px solid var(--line-1); border-radius: var(--radius-s);
    cursor: zoom-in;
  }
  /* The strip's pictures each keep --space-2 below them; the caption takes half of it back, to sit --space-1 under them. */
  .miko-pictures > figcaption { order: 1; flex: 0 0 100%; margin: calc(-1 * var(--space-1)) 0 0; }
  .miko-pictures:where(:has(> figcaption)) { margin-bottom: var(--space-2); }
  /* A caption belongs to its own figure: --space-5 before what follows, so its words are never as near the next picture.
     :where keeps each selector as weak as the margin it replaces, so an author's own sheet still wins. Figures in an
     .miko-row stand side by side, centered, and uneven margins would set them off that line. */
  figure:where(:has(> figcaption):not(:last-child, .miko-row > *)),
  .miko-pictures:where(:has(> figcaption):not(:last-child, .miko-row > *)) { margin-bottom: var(--space-5); }
  /* A picture offered as an option (docs/card-authoring.md "Pictures offered as options"): one outlined box, opening with
     its caption as a heading row, the option's number in a neutral square. Every box keeps the same margin, the last of a
     grid included, so boxes side by side stand equally tall. */
  .miko-option { margin: 0 0 var(--space-5); border: 1px solid var(--line-1); border-radius: var(--radius-m); overflow: hidden; }
  body > .miko-option:last-child { margin-bottom: var(--space-2); }
  /* The words hang beside the number, whose own --space-1 and the space typed after it make up --space-2; a mark wider
     than its square only pushes the first line along. */
  .miko-option > figcaption {
    --miko-option-mark: 22px;
    max-width: none; margin: 0; padding: var(--space-2); border-bottom: 1px solid var(--line-1); color: var(--fg-1);
    padding-inline-start: calc(2 * var(--space-2) + var(--miko-option-mark)); text-indent: calc(-1 * (var(--space-2) + var(--miko-option-mark)));
  }
  .miko-option > figcaption > b:first-child {
    display: inline-block; box-sizing: border-box; min-width: var(--miko-option-mark); margin-inline-end: var(--space-1); padding: 0 var(--space-1);
    text-align: center; text-indent: 0; font-family: var(--font-mono); font-weight: 500; line-height: 20px;
    background: var(--bg-3); border: 1px solid var(--line-2); border-radius: var(--radius-s);
  }
  .miko-option:not(.miko-pictures) > img { margin: 0 auto; }
  .miko-option > [data-miko-demo-play] { margin: var(--space-2); }
  .miko-option.miko-pictures > figcaption { order: -3; margin-bottom: var(--space-2); }
  /* The box clips its corners, and with them a ring drawn on the picture inside it, so the box wears the ring. */
  .miko-option:has(> :is(img, svg):focus-visible) { box-shadow: var(--focus-ring); }
  /* A Before and After pair (docs/card-authoring.md "Before and After
     pictures"): the bridge draws a marked pair as one picture split by a
     line, under a header of Before, its Slider and Side by side switch and
     After. Its words are drawn from data-miko-word, so the body's text holds
     none of them. One value, --miko-compare-split, moves the line: Before's
     clip and the line's transform read it, so a move lays nothing out. */
  .miko-compare { box-sizing: border-box; min-width: 0; margin: 0 0 var(--space-2); border: 1px solid var(--line-1); border-radius: var(--radius-m); overflow: hidden; }
  [data-miko-compare-cell] { padding: 0; }
  :is([data-miko-compare-cell], .miko-option) > .miko-compare { margin: 0; border: 0; border-radius: 0; }
  .miko-compare-head {
    display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: var(--space-2);
    padding: var(--space-1) var(--space-2); border-bottom: 1px solid var(--line-1); color: var(--fg-1); font-weight: 500;
  }
  [data-miko-compare-label]::before, .miko-compare-switch [data-miko-word]::before, .miko-compare-ends::before { content: attr(data-miko-word); }
  [data-miko-compare-label="after"] { justify-self: end; }
  .miko-compare-switch {
    display: inline-flex; gap: var(--space-1); padding: 2px;
    background: var(--bg-0); border: 1px solid var(--line-1); border-radius: var(--radius-pill);
  }
  .miko-compare-switch button {
    display: inline-flex; align-items: center; height: 22px; padding: 0 var(--space-2); border-color: var(--line-1);
    border-radius: var(--radius-pill); font-size: var(--text-xs); line-height: 1; color: var(--fg-3); white-space: nowrap;
  }
  .miko-compare-switch button[aria-checked="true"] { color: var(--accent); background: var(--accent-dim); border-color: var(--accent); }
  .miko-compare-stage {
    --miko-compare-split: 50%;
    position: relative; margin: 0 auto; max-width: 100%; overflow: hidden; background: var(--bg-1);
    cursor: ew-resize; touch-action: pan-y; user-select: none; -webkit-user-select: none;
  }
  .miko-compare-stage[hidden], .miko-compare-columns[hidden], .miko-compare-ends[hidden] { display: none; }
  .miko-compare-stage:focus-visible { box-shadow: var(--focus-ring-inset); }
  /* Where one picture is shorter, a hatch shows the rest of its side, and its words say where it ends. */
  .miko-compare-layer { position: absolute; inset: 0; background: repeating-linear-gradient(135deg, transparent 0 7px, var(--line-1) 7px 8px), var(--bg-1); }
  .miko-compare-layer[data-miko-compare-side="before"] { z-index: 2; clip-path: inset(0 calc(100% - var(--miko-compare-split)) 0 0); }
  .miko-compare-layer[data-miko-compare-side="before"]:dir(rtl) { clip-path: inset(0 0 0 calc(100% - var(--miko-compare-split))); }
  .miko-compare-layer[data-miko-compare-side="after"] { z-index: 1; }
  .miko-compare-layer > img {
    position: absolute; top: 0; inset-inline-start: 0; max-width: none; max-height: none; margin: 0;
    background: none; pointer-events: none; -webkit-user-drag: none;
  }
  .miko-compare-ends {
    position: absolute; inset-inline-start: var(--space-2); margin-top: var(--space-1);
    font-size: var(--text-xs); color: var(--fg-3); white-space: nowrap;
  }
  .miko-compare-layer[data-miko-compare-side="after"] > .miko-compare-ends { inset-inline-start: auto; inset-inline-end: var(--space-2); }
  .miko-compare-line { position: absolute; inset: 0; z-index: 3; transform: translateX(var(--miko-compare-split)); pointer-events: none; }
  .miko-compare-line:dir(rtl) { transform: translateX(calc(var(--miko-compare-split) * -1)); }
  .miko-compare-line::before {
    content: ""; position: absolute; top: 0; bottom: 0; left: -1px; width: 2px;
    background: var(--accent); box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.35);
  }
  .miko-compare-line:dir(rtl)::before { left: auto; right: -1px; }
  .miko-compare-grip {
    position: absolute; top: 50%; left: -14px; width: 28px; height: 28px; margin-top: -14px; box-sizing: border-box;
    border-radius: 50%; background: var(--bg-2); border: 1.5px solid var(--accent); box-shadow: var(--shadow-1);
  }
  .miko-compare-line:dir(rtl) .miko-compare-grip { left: auto; right: -14px; }
  .miko-compare-grip::before, .miko-compare-grip::after {
    content: ""; position: absolute; top: 50%; width: 5px; height: 5px; margin-top: -3.5px;
    border: solid var(--accent); border-width: 0 0 1.5px 1.5px;
  }
  .miko-compare-grip::before { left: 6px; transform: rotate(45deg); }
  .miko-compare-grip::after { right: 6px; transform: rotate(-135deg); }
  .miko-compare-columns { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .miko-compare-columns > div { min-width: 0; padding: var(--space-2); }
  .miko-compare-columns > div + div { border-inline-start: 1px solid var(--line-1); }
  .miko-compare-columns img { margin: 0; }
  /* A demo (docs/card-authoring.md "Demo recordings"): its poster shows like
     any picture, and the bridge draws one Play button under it, with the
     recording's length, which opens the viewer playing it. Nothing in the
     body moves. */
  [data-miko-demo-play] {
    display: flex; align-items: center; gap: var(--space-2); width: max-content;
    margin: var(--space-2) 0 0; background: var(--bg-2);
  }
  [data-miko-demo-play]::before {
    content: ""; flex: none; width: 0; height: 0;
    border-style: solid; border-width: 5px 0 5px 8px;
    border-color: transparent transparent transparent currentColor;
  }
  /* A sound clip (docs/card-authoring.md "Sound clips"): the bridge draws a
     Listen button with the clip's length at the start of its figure, above
     its caption; a press plays it in the card's sound strip under the body.
     Nothing in the body plays. */
  figure[data-miko-sound] { margin: var(--space-2) 0; }
  figure[data-miko-sound]:where(:has(> figcaption):not(:last-child, .miko-row > *)) { margin-bottom: var(--space-5); }
  figure[data-miko-sound] > figcaption { margin-top: var(--space-1); }
  [data-miko-sound-play] {
    display: flex; align-items: center; gap: var(--space-2); width: max-content;
    background: var(--bg-2); font-variant-numeric: tabular-nums;
  }
  [data-miko-sound-play]::before {
    content: ""; flex: none; width: 0; height: 0;
    border-style: solid; border-width: 5px 0 5px 8px;
    border-color: transparent transparent transparent currentColor;
  }
  /* Text to take out of the app as written (docs/card-authoring.md "Text to
     take out"): a block marked data-miko-copy sits in a box, and the bridge
     floats one Copy into its top-right corner, ahead of its text, so the text
     wraps beside it and never under it. The word is the button's ::before,
     never its text, so the block's own text holds no Copy. */
  [data-miko-copy]:not(button) {
    display: flow-root; margin: var(--space-2) 0; padding: var(--space-2) var(--space-3);
    background: var(--bg-1); border: 1px solid var(--line-1); border-radius: var(--radius-m);
  }
  /* Authors also write a marked block as raw lines with no paragraphs or
     breaks (a <div> holding an email as typed); its line breaks are the text's
     own, so it keeps them as a <pre> does, and Copy, which copies what shows,
     keeps them too. A block built from paragraphs, <br> or other blocks keeps
     normal whitespace, or the newlines between its tags would show as extra
     lines. */
  [data-miko-copy]:not(button, pre):not(:has(> :is(p, div, pre, br, ul, ol, dl, table, blockquote, figure, details, h1, h2, h3, h4, h5, h6, hr, section))) {
    white-space: pre-wrap; overflow-wrap: anywhere;
  }
  [data-miko-copy]:not(button) > :first-child + * { margin-top: 0; }
  [data-miko-copy]:not(button) > :last-child { margin-bottom: 0; }
  [data-miko-copy-button] {
    float: inline-end; margin-block: 0 var(--space-1); margin-inline: var(--space-2) calc(-1 * var(--space-1));
    padding: 1px var(--space-2); font-size: var(--text-xs); color: var(--fg-2); background: var(--bg-2);
    border-color: var(--line-1); user-select: none; -webkit-user-select: none;
  }
  [data-miko-copy-button]::before { content: attr(data-miko-word); }
  [data-miko-copy-button][data-miko-copied] { color: var(--ok); }
  /* Something new (card pictures, contract v4.69): a figure marked
     data-miko-new carries a New tag over its first corner, so a picture
     with no before reads as new, never as an omission. */
  [data-miko-new] { position: relative; }
  [data-miko-new]::before {
    content: "New"; position: absolute; top: var(--space-1); inset-inline-start: var(--space-1); z-index: 1;
    padding: 1px var(--space-1); pointer-events: none;
    font-family: var(--font-ui); font-size: var(--text-xs); color: var(--fg-1);
    background: var(--accent-dim); border: 1px solid var(--accent); border-radius: var(--radius-s);
  }
  /* An option's number holds the first corner. */
  .miko-option[data-miko-new]::before { inset-inline: auto var(--space-1); }
  /* One picture per theme (the startup note's hero pairs, docs/release-notes.md):
     an element marked data-miko-theme shows only while the frame is in that
     theme, so a dark and a light picture of one view swap when the theme does. */
  :root:not([data-theme="light"]) [data-miko-theme="light"],
  :root[data-theme="light"] [data-miko-theme="dark"] { display: none; }
  /* An ask to keep a secret (docs/secrets.md): its line saying where to type
     the values is for a window or phone that draws no field; this one does. */
  [data-miko-secret-elsewhere] { display: none; }
  ul, ol { padding-inline-start: var(--space-4); }
  li + li { margin-top: var(--space-1); }
  a { color: var(--accent); text-decoration: underline; text-underline-offset: 2px; }
  /* A task key the bridge linked (FI3-594) reads as a link in the words around it, in
     its two parts on one line (#311); resting on a part marks only that part with a
     row's hover surface while its summary is open, and a rest on the same task
     elsewhere in the window marks the number part, the task's (data-miko-lit, INF-237). */
  [data-miko-key], a[data-miko-task] { white-space: nowrap; }
  a[data-miko-task] { cursor: pointer; border-radius: var(--radius-s); }
  a[data-miko-task]:hover, a[data-miko-task]:not([data-miko-key-part])[data-miko-lit],
  [data-miko-key][data-miko-lit] > a[data-miko-key-part="number"] { background: var(--bg-3); }
  /* An address the bridge linked from the words (INF-7045) breaks anywhere,
     so a long one wraps inside the narrowest phone's card instead of widening it. */
  a[data-miko-address] { overflow-wrap: anywhere; }
  /* A knowledge reference the bridge linked (docs/knowledge.md, "References in an
     answer"): the entry's id as a link, led by a dot in its standing's state color -
     ok for checked with evidence, warn for one to recheck or with differing evidence. */
  a[data-miko-entry] { cursor: pointer; border-radius: var(--radius-s); font-family: var(--font-mono); white-space: nowrap; }
  a[data-miko-entry]:hover { background: var(--bg-3); }
  /* A standing direction has no standing to mark, so its id is a link and nothing more. */
  a[data-miko-entry]:not([data-miko-direction])::before {
    content: ""; display: inline-block; width: 6px; height: 6px; margin: 0 0 1px; margin-inline: 1px 4px;
    border-radius: 50%; background: var(--fg-3); vertical-align: middle;
  }
  a[data-miko-entry][data-miko-standing="ok"]::before { background: var(--ok); }
  a[data-miko-entry][data-miko-standing="warn"]::before { background: var(--warn); }
  code, pre, .miko-mono { font-family: var(--font-mono); font-size: var(--text-sm); color: var(--fg-1); }
  /* A card's frame never scrolls sideways, so a command wider than it would be cut off
     with no way to read its end: a code block wraps instead, breaking inside a word only
     when it has no other break (a URL, a hash). */
  pre { white-space: pre-wrap; overflow-wrap: anywhere; }
  /* A link in mono - a pull request a body names by its number (FI3-1307) - reads as
     every pull request link the app draws: the accent, underlined only while rested on. */
  a.miko-mono { color: var(--accent); text-decoration: none; }
  a.miko-mono:hover { text-decoration: underline; }
  .miko-muted { color: var(--fg-3); }
  .miko-row { display: flex; align-items: center; gap: var(--space-2); }
  .miko-grid { display: grid; gap: var(--space-2); }
  .miko-panel { padding: var(--space-3); border: 1px solid var(--line-1); border-radius: var(--radius-m); }
  .miko-facts { display: flex; flex-wrap: wrap; gap: var(--space-2) var(--space-4); }
  /* Its hairline parts it from a body above; beside a card's buttons it stands alone. */
  * + .miko-facts { border-top: 1px solid var(--line-1); padding-top: var(--space-2); margin: var(--space-3) 0 0; }
  .miko-fact { display: flex; flex-direction: column; min-width: 0; max-width: 100%; }
  .miko-fact-k { font-size: var(--text-sm); color: var(--fg-3); white-space: nowrap; }
  .miko-fact-v { font-size: var(--text-sm); color: var(--fg-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  /* A pull request reads as every pull request link the app draws: underlined only while rested on. */
  .miko-fact-v a { text-decoration: none; }
  .miko-fact-v a:hover { text-decoration: underline; }
  /* The batch's own words on a sent-back change wrap whole, so its link stays in view (INF-3208). */
  .miko-fact[data-fact="batch"] .miko-fact-v { white-space: normal; overflow-wrap: anywhere; }
  .miko-facts > .miko-check-verdict { flex-basis: 100%; min-width: 0; margin: 0; padding: 0; border: 0; font-size: var(--text-sm); }
  .miko-check-verdict summary { overflow-wrap: anywhere; }
  .miko-check-verdict summary > span:last-child { color: var(--fg-2); }
  .miko-check-evidence { white-space: pre-wrap; overflow-wrap: anywhere; color: var(--fg-3); }
  /* The host's own line under a failed check: main fails it too, in the open. */
  .miko-facts > .miko-check-outside { flex-basis: 100%; min-width: 0; margin: calc(-1 * var(--space-1)) 0 0; font-size: var(--text-sm); color: var(--fg-2); overflow-wrap: anywhere; }
  /* The app's line on a merge card: whether its click closes the task (INF-2490). */
  .miko-facts > .miko-merge-closes { flex-basis: 100%; min-width: 0; margin: 0; font-size: var(--text-sm); color: var(--fg-2); }
  /* A merge card's foot (INF-3709's plan): a status line, one state per fact, the
     reference at its far end, then what needs the captain. The rules above still
     draw the strips saved on past cards and the setup card's cells. */
  .miko-facts > .miko-foot-line { flex-basis: 100%; min-width: 0; max-width: none; margin: 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-1) var(--space-5); }
  /* The states take the room the reference leaves, which keeps it at the far end. */
  .miko-foot-states { flex: 1 1 auto; display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-1) var(--space-5); min-width: 0; }
  /* A state reads on one line; one wider than the card is cut by an ellipsis, never widening the card.
     Its padding, taken back by its margin, keeps the focus ring clear of its words. The row counts
     only the words when it decides whether the reference fits beside the states, so the cap holds
     the words, not the padded box, which would cut a state the row kept room for (INF-10868). */
  .miko-foot-state { box-sizing: content-box; max-width: 100%; overflow: hidden; text-overflow: ellipsis; padding: 0 3px; margin: 0 -3px; font-size: var(--text-sm); color: var(--fg-2); white-space: nowrap; border-radius: var(--radius-s); }
  /* What fails or warns reads first: it is sorted first and takes the primary text color. */
  .miko-foot-state[data-level="problem"], .miko-foot-state[data-level="warn"] { color: var(--fg-1); font-weight: 500; }
  .miko-foot-state .miko-fact-dot { margin-inline-end: 6px; }
  /* Words that stand without a label, such as no checks, start the state with a capital. */
  .miko-foot-alone .miko-foot-v { display: inline-block; }
  .miko-foot-alone .miko-foot-v::first-letter { text-transform: uppercase; }
  .miko-foot-age { font-weight: 400; color: var(--fg-3); }
  .miko-foot-line a, .miko-foot-why a { text-decoration: none; }
  .miko-foot-line a:hover, .miko-foot-why a:hover { text-decoration: underline; }
  /* A state's words on rest, for the keyboard: its title is the pointer's. The line
     takes the row under the states without widening them, so the reference stays put. */
  .miko-foot-rest { display: none; order: 1; flex: none; width: 0; min-width: 100%; font-size: var(--text-xs); color: var(--fg-3); overflow-wrap: anywhere; }
  .miko-foot-state:focus-visible + .miko-foot-rest, .miko-foot-state:has(:focus-visible) + .miko-foot-rest { display: block; }
  .miko-foot-ref { min-width: 0; max-width: 100%; display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px var(--space-4); font-size: var(--text-xs); color: var(--fg-3); white-space: nowrap; }
  .miko-foot-ref a, .miko-foot-ref [data-fact="lines"] { font-family: var(--font-mono); }
  .miko-foot-ref > span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
  /* On a card its window cuts off, the facts take one line (docs/card-authoring.md,
     "The fact strip"): the change's name gives way, and with less than 120px left
     for it the reference takes a line of its own. The name reads left to right in
     every language, so its end is what a right-to-left card shortens. */
  html[data-miko-facts-cut] .miko-foot-states { display: contents; }
  html[data-miko-facts-cut] .miko-foot-ref { flex: 1 1 min-content; flex-wrap: nowrap; justify-content: flex-end; }
  html[data-miko-facts-cut] .miko-foot-ref > [data-fact] { flex: none; }
  html[data-miko-facts-cut] .miko-foot-ref > [data-fact="project"] { display: none; }
  html[data-miko-facts-cut] .miko-foot-ref > [data-fact="into"] { flex: 0 1 auto; min-width: 0; }
  html[data-miko-facts-cut] .miko-foot-ref > [data-fact="change"] { flex: 1 1 auto; width: var(--miko-foot-change, 120px); max-width: max-content; min-width: 0; border-radius: var(--radius-s); direction: ltr; }
  .miko-foot-ref:has([data-fact="change"]:focus-visible, [data-fact="change"] :focus-visible) ~ .miko-foot-whole { display: block; }
  .miko-facts > .miko-foot-needs { flex-basis: 100%; min-width: 0; display: grid; gap: 6px; padding-inline-start: var(--space-4); }
  /* Why a state needs the captain, such as the batch's own words, wrapped whole (INF-3208). */
  .miko-foot-why { margin: 0; font-size: var(--text-sm); color: var(--fg-2); max-width: 76ch; overflow-wrap: anywhere; }
  .miko-foot-why a { white-space: nowrap; }
  .miko-foot-why details { border: 0; padding: 0; margin: var(--space-1) 0 0; }
  /* A failed check: the verdict, never broken, then the name on the same line, cut by
     an ellipsis; an open row shows the whole name. */
  .miko-foot-needs > .miko-check-verdict { min-width: 0; max-width: none; margin: 0; padding: 0; border: 0; font-size: var(--text-sm); }
  .miko-foot-needs > details.miko-check-verdict > summary { max-width: none; border-radius: var(--radius-s); display: grid; grid-template-columns: auto max-content minmax(0, 1fr); align-items: center; gap: var(--space-2); font-weight: 400; padding: 0 var(--space-1); margin: 0 calc(-1 * var(--space-1)); }
  .miko-foot-needs > details.miko-check-verdict[open] > summary { margin-bottom: var(--space-1); }
  .miko-foot-needs > p.miko-check-verdict { display: grid; grid-template-columns: max-content minmax(0, 1fr); align-items: center; gap: var(--space-2); padding-inline-start: 13px; }
  .miko-foot-needs .miko-check-v { color: var(--fg-1); white-space: nowrap; }
  .miko-foot-needs .miko-check-verdict .miko-check-name { min-width: 0; font-size: var(--text-xs); color: var(--fg-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .miko-foot-needs details.miko-check-verdict[open] .miko-check-name { white-space: normal; overflow-wrap: anywhere; }
  .miko-foot-needs .miko-check-evidence { margin: 0; margin-inline-start: 13px; color: var(--fg-2); max-width: 76ch; }
  .miko-foot-needs > .miko-check-outside { min-width: 0; margin: -2px 0 0; margin-inline-start: 13px; font-size: var(--text-sm); color: var(--fg-2); max-width: 76ch; overflow-wrap: anywhere; }
  .miko-followups { margin: var(--space-3) 0 0; }
  .miko-followups-k { font-size: var(--text-sm); color: var(--fg-3); margin-bottom: 2px; }
  /* A row stays one line while the title keeps at least 8em beside the word;
     on a narrower card, such as a phone's, only the word moves to a line of
     its own under the title, at the row's end, since the longest words run
     past 300 px in some languages. */
  .miko-followup { display: flex; flex-wrap: wrap; align-items: baseline; column-gap: var(--space-2); font-size: var(--text-sm); line-height: 1.8; }
  .miko-followup-key { flex: none; font-family: var(--font-mono); font-size: var(--text-xs); color: var(--fg-3); }
  .miko-followup-title { flex: 1 1 0; min-width: 8em; color: var(--fg-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .miko-followup-word { margin-inline-start: auto; text-align: end; color: var(--fg-3); }
  .miko-followup[data-followup="hold"] .miko-followup-word { color: var(--warn); }
  /* When each part and step of a plan starts, drawn by the host as a chart after the plan's own words (planPartsStrip):
     each row's words beside a track, a bar where it starts, and each wait a dashed line drawn row by row, so the rows
     touch with no gap and every line's place is the row's own: --miko-gantt-y is the middle of a row's first line. */
  .miko-plan-parts { margin: var(--space-3) 0; padding: var(--space-2) var(--space-3); border: 1px solid var(--line-1); border-radius: var(--radius-m); }
  .miko-plan-parts-k { font-size: var(--text-sm); color: var(--fg-3); margin-bottom: var(--space-1); }
  /* The plain list, drawn for a plan whose every part and step starts at approval and saved before the chart on a past card: two columns. */
  .miko-plan-parts ol:not(.miko-gantt-rows) { list-style: none; margin: 0; padding: 0; }
  .miko-plan-parts ol:not(.miko-gantt-rows) > li { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: var(--space-2); align-items: baseline; }
  .miko-plan-parts ol:not(.miko-gantt-rows) > li + li { margin-top: var(--space-2); }
  .miko-plan-part-n { min-width: 2ch; text-align: end; font-family: var(--font-mono); font-size: var(--text-xs); color: var(--fg-3); }
  .miko-gantt-rows { list-style: none; max-width: none; margin: 0; padding: calc(var(--text-xs) * 1.8) 0 0; display: grid; grid-template-columns: auto minmax(0, 1fr) minmax(0, 0.8fr); column-gap: var(--space-2); }
  .miko-gantt-rows > li { --miko-gantt-y: calc(var(--space-1) + 0.75em); grid-column: 1 / -1; display: grid; grid-template-columns: subgrid; align-items: start; padding: var(--space-1) 0; line-height: 1.5; }
  .miko-gantt-rows > li + li { border-top: 1px solid var(--line-1); }
  .miko-gantt-rows .miko-plan-part-n { line-height: calc(1.5 * var(--text-base)); }
  [data-miko-plan-step] > .miko-plan-part-n { color: var(--captain); }
  .miko-plan-parts strong { color: var(--fg-1); font-weight: 500; }
  .miko-gantt-rows > li > div > strong { display: block; }
  .miko-plan-parts p { margin: 0; font-size: var(--text-sm); color: var(--fg-2); }
  .miko-plan-parts ul { margin: 0; padding-inline-start: var(--space-4); font-size: var(--text-sm); color: var(--fg-2); }
  .miko-plan-parts ul > li { margin: 0; }
  .miko-plan-part-out { color: var(--fg-3); }
  .miko-gantt { position: relative; align-self: stretch; margin-block: calc(-1 * var(--space-1)); margin-inline-end: var(--space-1); border-inline-start: 1px solid var(--accent); }
  .miko-gantt > i { position: absolute; display: block; box-sizing: border-box; }
  .miko-gantt-axis { position: absolute; inset-inline-start: 0; bottom: 100%; margin-bottom: 2px; font-size: var(--text-xs); line-height: 1.3; color: var(--accent); white-space: nowrap; }
  .miko-gantt-bar { top: calc(var(--miko-gantt-y) - 5px); height: 10px; border: 1px solid var(--line-2); border-radius: var(--radius-s); background: var(--bg-3); }
  .miko-gantt-step { border-color: var(--captain); background: var(--captain-dim); }
  .miko-gantt-if { border-style: dashed; }
  .miko-gantt-tick { top: calc(var(--miko-gantt-y) - 8px); height: 16px; width: 2px; margin-inline-start: -1px; background: var(--fg-2); }
  .miko-gantt-mark { top: calc(var(--miko-gantt-y) - 5px); width: 10px; height: 10px; margin-inline-start: -5px; background: var(--fg-2); transform: rotate(45deg); }
  .miko-gantt-v { width: 0; top: 0; bottom: 0; border-inline-start: 1px dashed var(--fg-3); }
  .miko-gantt-from { top: calc(var(--miko-gantt-y) + 5px); }
  .miko-gantt-to { bottom: auto; height: var(--miko-gantt-y); }
  .miko-gantt-h { top: var(--miko-gantt-y); height: 0; border-top: 1px dashed var(--fg-3); }
  .miko-gantt-note { margin: var(--space-2) 0 0; font-size: var(--text-xs); color: var(--fg-3); }
  /* The chart's key: each mark it draws, small, beside its words. */
  .miko-plan-parts .miko-gantt-key { display: flex; flex-wrap: wrap; gap: var(--space-1) var(--space-3); margin: var(--space-2) 0 0; font-size: var(--text-xs); color: var(--fg-3); }
  .miko-gantt-key > span { display: inline-flex; align-items: center; gap: var(--space-1); }
  .miko-gantt-key i { display: inline-block; box-sizing: border-box; }
  .miko-gantt-key-wait { width: 14px; height: 0; border-top: 1px dashed var(--fg-3); }
  .miko-gantt-key-tick { width: 2px; height: 12px; background: var(--fg-2); }
  .miko-gantt-key-if { width: 18px; height: 10px; border: 1px dashed var(--line-2); border-radius: var(--radius-s); background: var(--bg-3); }
  .miko-gantt-key-outside { width: 8px; height: 8px; margin-inline: 1px; background: var(--fg-2); transform: rotate(45deg); }
  /* A plan card's steps only the captain can do, beside its chart (planStepsPanel): the after-merge strip's look. */
  .miko-plan-steps { margin: var(--space-3) 0; padding: var(--space-2) var(--space-3); border: 1px solid var(--line-1); border-radius: var(--radius-m); color: var(--fg-2); }
  .miko-plan-steps p { margin: 0; }
  .miko-plan-steps-k { color: var(--warn); }
  .miko-plan-steps ul { margin: var(--space-1) 0 0; padding-inline-start: var(--space-4); }
  .miko-plan-steps li + li { margin-top: var(--space-2); }
  .miko-plan-steps li > span { color: var(--fg-1); }
  /* A part's careful review tick, under its start and condition lines, and the planner's reason for recommending it. */
  .miko-plan-parts .miko-plan-careful { margin-top: var(--space-1); font-size: var(--text-sm); color: var(--fg-2); }
  .miko-plan-parts .miko-plan-careful-rest { padding-inline-start: calc(13px + var(--space-2)); font-size: var(--text-xs); color: var(--fg-3); }
  .miko-plan-parts .miko-plan-careful:has(:focus-visible) + .miko-plan-careful-rest { display: block; }
  .miko-plan-parts .miko-plan-careful-why { padding-inline-start: calc(13px + var(--space-2)); color: var(--fg-3); }
  .miko-fact-dot { vertical-align: -1px; margin-inline-end: var(--space-1); }
  /* The Critique line of a plan card saved before the Critique block: the body's last line. */
  .miko-plan-critique { max-width: none; margin: var(--space-4) 0 0; padding-block-start: var(--space-2); border-block-start: 1px solid var(--line-1); font-size: var(--text-sm); color: var(--fg-2); }
  /* What an adviser or a critic concluded (outcomeBlock), opening the card: the headline leads, and everything under it lines up with its words. Orange marks something to weigh, not an error. */
  ${OUTCOME_BLOCK} { --miko-outcome-dot: 14px; container-type: inline-size; margin: 0 0 var(--space-3); padding: var(--space-3); border: 1px solid var(--line-2); border-radius: var(--radius-m); background: var(--bg-1); }
  ${OUTCOME_BLOCK}[data-state="warn"] { border-color: var(--warn); }
  ${OUTCOME_BLOCK} > * + * { margin: var(--space-2) 0 0; margin-inline-start: calc(var(--miko-outcome-dot) + var(--space-2)); }
  [data-miko-outcome-head] { display: flex; gap: var(--space-2); font-size: var(--text-md); font-weight: 600; line-height: 1.35; color: var(--fg-1); }
  [data-miko-outcome-head] > svg { flex: none; width: var(--miko-outcome-dot); height: var(--miko-outcome-dot); margin: calc((1lh - var(--miko-outcome-dot)) / 2) 0 0; }
  ${OUTCOME_BLOCK} dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 2px var(--space-3); }
  ${OUTCOME_BLOCK} dl > div { display: contents; }
  ${OUTCOME_BLOCK} dt { font-size: var(--text-sm); line-height: calc(var(--text-base) * var(--leading-body)); color: var(--fg-3); }
  ${OUTCOME_BLOCK} dd { margin: 0; color: var(--fg-1); }
  ${OUTCOME_BLOCK} dd p { margin: 2px 0 var(--space-1); color: var(--fg-2); }
  ${OUTCOME_BLOCK} > .miko-muted { font-size: var(--text-sm); }
  ${OUTCOME_BLOCK} details { padding: 0; border: 0; background: none; font-size: var(--text-sm); }
  ${OUTCOME_BLOCK} summary { padding: 0; font-weight: 500; color: var(--fg-2); }
  ${OUTCOME_BLOCK} details > :not(summary) { margin: var(--space-2) 0 0; }
  ${OUTCOME_BLOCK} [data-miko-outcome-part] { font-weight: 500; color: var(--fg-1); }
  @container (max-width: 420px) {
    ${OUTCOME_BLOCK} > * + * { margin-inline-start: 0; }
    ${OUTCOME_BLOCK} :is(dl, dl > div) { display: block; }
    ${OUTCOME_BLOCK} dl > div + div { margin-top: var(--space-1); }
    ${OUTCOME_BLOCK} :is(dt, dd) { display: inline; }
    ${OUTCOME_BLOCK} dt { margin-inline-end: var(--space-2); }
  }
  /* The rounds a cap counts, after a cell's words (factRoundsSvg), and the word held once the cap stands. */
  .miko-fact-rounds { vertical-align: -1px; margin-inline-start: var(--space-2); }
  .miko-fact-held { color: var(--danger); margin-inline-start: var(--space-1); }
  /* What a card's button sends where the project lives, drawn by the host (FI3-1571). */
  .miko-call { margin: var(--space-3) 0 0; padding: var(--space-2) var(--space-3); border: 1px solid var(--line-1); border-radius: var(--radius-m); }
  .miko-call-k { font-size: var(--text-sm); color: var(--fg-3); margin-bottom: 2px; }
  .miko-call-line { font-family: var(--font-mono); font-size: var(--text-sm); color: var(--fg-1); overflow-wrap: anywhere; }
  .miko-call pre { margin: var(--space-1) 0 0; padding: var(--space-2); background: var(--bg-1); border-radius: var(--radius-s); max-height: 240px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
  .miko-call ul { margin: var(--space-1) 0 0; }
  .miko-call li[data-miko-skip="check"] { color: var(--warn); }
  .miko-call-gap details { border: 0; padding: 0; margin: var(--space-2) 0 0; }
  .miko-call-gap fieldset label + details { margin: var(--space-1) 0 var(--space-2); margin-inline-start: var(--space-5); }
  .miko-call-gap dt { font-size: var(--text-sm); color: var(--fg-3); margin-top: var(--space-2); }
  .miko-call-gap dd { margin: var(--space-1) 0 0; color: var(--fg-2); }
  .miko-call-gap dd.miko-mono { color: var(--fg-1); }
  .miko-call p { margin: var(--space-1) 0 0; font-size: var(--text-sm); }
  /* The rows of a card listing several asks to one connection (INF-2993): each row is
     one call with a bar on its left and its Allow box on its right, ticked as the card
     comes; an unticked row loses its bar and is struck through, and a tally under the
     rows counts the ticked ones as boxes change. */
  .miko-asks { list-style: none; margin: var(--space-3) 0; padding: 0; counter-reset: miko-runs miko-out miko-all; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--space-2); }
  .miko-ask { --miko-ask-edge: var(--ok); position: relative; counter-increment: miko-runs miko-all; margin: 0; padding: var(--space-2) var(--space-3); padding-inline-start: calc(var(--space-3) + 2px); border: 1px solid var(--line-1); border-radius: var(--radius-m); background: var(--bg-1); transition: opacity var(--dur-med) ease; }
  /* The row's 3px edge lies over its hairline along the straight part of its leading side and stops where
     the corners begin, so it never bends (design skill readme, "Accent edges"). */
  .miko-ask::before, .miko-build::before {
    content: ""; position: absolute; inset-block: calc(var(--radius-m) - 1px); inset-inline-start: -1px; width: 3px;
    background: var(--miko-ask-edge); transition: background-color var(--dur-med) ease;
  }
  .miko-ask:has(input:not(:checked)) { --miko-ask-edge: var(--line-2); counter-increment: miko-out miko-all; background: transparent; }
  .miko-ask-removes { --miko-ask-edge: var(--warn); }
  .miko-ask-removes .miko-ask-name { color: var(--warn); }
  /* A grid, not a one-line flex row: the joined tag and the Allow box cannot shrink, so beside them on one line
     the request took the whole shortfall and drew one character per line on a phone. The tag sits under the
     request, so a joined row's request is as wide as any other's. */
  .miko-ask-head { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; column-gap: var(--space-2); row-gap: var(--space-1); min-width: 0; }
  .miko-ask-n { font-family: var(--font-mono); font-size: var(--text-xs); color: var(--fg-3); min-width: 1.2em; }
  .miko-ask-name { font-weight: 500; color: var(--fg-1); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .miko-ask-call { white-space: normal; overflow-wrap: anywhere; }
  .miko-ask-joined { font-size: var(--text-xs); color: var(--accent); background: var(--accent-dim); border-radius: var(--radius-s); padding: 0 var(--space-1); white-space: nowrap; grid-row: 2; grid-column: 2; justify-self: start; }
  .miko-ask-out { grid-row: 1; grid-column: 3; display: inline-flex; align-items: center; gap: var(--space-1); font-size: var(--text-sm); color: var(--fg-2); white-space: nowrap; cursor: pointer; }
  .miko-ask-input { box-sizing: border-box; width: 100%; max-width: none; margin: var(--space-2) 0 0; padding: var(--space-1) var(--space-2); background: var(--bg-0); border-radius: var(--radius-s); font-family: var(--font-mono); font-size: var(--text-sm); color: var(--fg-1); white-space: pre-wrap; overflow-wrap: anywhere; }
  dl.miko-ask-input { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: var(--space-3); }
  .miko-ask-input dt { color: var(--fg-3); }
  /* A check's uses and cost are sentences, not a call's input (INF-18616). */
  .miko-check-list .miko-ask-input { font-family: var(--font-ui); }
  .miko-check-list .miko-asks { max-width: none; }
  .miko-ask-input dd { margin: 0; overflow-wrap: anywhere; }
  /* Fields inside a field, and a list's items, step in behind a hairline. */
  .miko-ask-input dl { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: var(--space-3); margin: 0; }
  ul.miko-ask-input, .miko-ask-input ul { list-style: none; }
  .miko-ask-input ul { margin: 0; padding: 0; }
  .miko-ask-input li { margin: 0; }
  .miko-ask-input :is(dd, li) > dl { padding-inline-start: var(--space-2); border-inline-start: 1px solid var(--line-1); }
  .miko-ask-input li + li:has(> :is(dl, ul)) { margin-top: var(--space-1); }
  /* A long value shows its first two lines and opens in place, its opener in the interface's face. */
  .miko-ask-long { border: 0; padding: 0; margin: 0; }
  .miko-ask-long > summary { display: block; }
  .miko-ask-long > summary::before { content: none; }
  .miko-ask-start { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; color: var(--fg-1); }
  /* An inline block takes no line through from an unticked row: its opener still works. */
  :is(.miko-ask-all, .miko-ask-less) { display: inline-block; font-family: var(--font-ui); color: var(--accent); }
  .miko-ask-long:not([open]) .miko-ask-less, .miko-ask-long[open] :is(.miko-ask-start, .miko-ask-all) { display: none; }
  /* A consent card's rows (ConsentDialog.prompt.md, "On a card"): what is added, a label beside
     each value; a panel's permission lines under its name; one quiet line under the rows and
     Full details folded below it, borderless. */
  dl.miko-grants { display: grid; grid-template-columns: max-content minmax(0, 1fr); align-items: baseline; gap: var(--space-2) var(--space-4); margin: 0 0 var(--space-3); }
  .miko-grants dt { margin: 0; font-size: var(--text-sm); color: var(--fg-3); white-space: nowrap; }
  .miko-grants dd { grid-column: 2; margin: 0; min-width: 0; color: var(--fg-2); overflow-wrap: anywhere; }
  .miko-grants dd b { font-weight: 500; color: var(--fg-1); }
  .miko-grants-source { display: block; font-size: var(--text-sm); color: var(--fg-3); background: none; padding: 0; }
  .miko-grants dd .miko-grants-source b { font-weight: 400; }
  .miko-grants-quiet { font-size: var(--text-sm); color: var(--fg-3); }
  .miko-grants-lines { display: block; font-size: var(--text-sm); }
  .miko-grants-lines > span { display: block; }
  .miko-grants-note { margin: 0; font-size: var(--text-sm); color: var(--fg-3); }
  .miko-grants-more { border: 0; padding: 0; margin: var(--space-2) 0 0; font-size: var(--text-sm); }
  .miko-grants-more[open] > summary { margin-bottom: var(--space-2); }
  .miko-grants-more h6 { margin: var(--space-2) 0 var(--space-1); }
  .miko-grants-more dl.miko-grants { gap: var(--space-1) var(--space-4); margin: 0 0 var(--space-2); }
  .miko-grants-more dl.miko-grants:last-child { margin-bottom: 0; }
  .miko-grants-more dt { font-size: inherit; }
  .miko-grants-more code { color: var(--fg-1); }
  .miko-ask-why { margin: var(--space-1) 0 0; font-size: var(--text-sm); color: var(--fg-2); }
  .miko-ask:has(input:not(:checked)) :is(.miko-ask-name, .miko-ask-input, .miko-ask-why) { opacity: 0.45; text-decoration: line-through; text-decoration-color: var(--fg-3); }
  .miko-asks-tally { margin: 0; padding: 0 var(--space-1); font-size: var(--text-sm); color: var(--fg-2); }
  .miko-asks-tally::before { content: counter(miko-runs) attr(data-of) counter(miko-all) attr(data-ticked); white-space: pre; }
  /* A reader's Build row: the task it would file from an open issue, its brief whole and
     one choice of when to start it, outside the tally since it has no tick. */
  .miko-build { --miko-ask-edge: var(--accent); position: relative; margin: 0; padding: var(--space-2) var(--space-3); padding-inline-start: calc(var(--space-3) + 2px); border: 1px solid var(--line-1); border-radius: var(--radius-m); background: var(--bg-1); }
  .miko-build-facts { margin: var(--space-1) 0 0; font-size: var(--text-sm); color: var(--fg-2); }
  .miko-build-choice { display: flex; flex-wrap: wrap; gap: var(--space-1) var(--space-3); margin: var(--space-2) 0 0; }
  .miko-build-choice legend { font-size: var(--text-sm); }
  .miko-build-choice label { font-size: var(--text-sm); }
  .miko-build-always { margin-top: var(--space-2); font-size: var(--text-sm); }
  .miko-asks-buttons { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: var(--space-1) var(--space-3); margin: 0 0 var(--space-2); font-size: var(--text-sm); }
  .miko-asks-buttons dt { color: var(--fg-1); font-weight: 500; }
  .miko-asks-buttons dd { margin: 0; color: var(--fg-2); }
  .miko-asks-buttons > div { display: contents; }
  table { width: 100%; border-collapse: collapse; }
  th, td { padding: var(--space-2); border-bottom: 1px solid var(--line-1); text-align: start; }
  th { color: var(--fg-1); font-weight: 500; }
  input, select, textarea {
    font-family: var(--font-ui); font-size: var(--text-base); color: var(--fg-1);
    background: var(--surface-input); border: 1px solid var(--field-line, var(--line-1));
    border-radius: var(--radius-m); padding: var(--space-2) var(--space-3); outline: none;
  }
  input:focus, select:focus, textarea:focus { border-color: var(--field-line, var(--line-2)); box-shadow: var(--focus-ring); }
  /* Questions in the body (inline decisions, contract 4.22): a fieldset is
     one question, its legend the ask and each option a row of its own. The
     author may present a question however it reads best; these rules only
     keep a plain form on-brand. */
  fieldset {
    min-width: 0; margin: 0 0 var(--space-2); padding: var(--space-1) var(--space-3) var(--space-3);
    border: 1px solid var(--line-1); border-radius: var(--radius-m);
  }
  legend { padding: 0 var(--space-1); color: var(--fg-1); font-weight: 500; }
  input:is([type="radio"], [type="checkbox"], [type="range"]) {
    padding: 0; border: none; background: none; accent-color: var(--accent);
  }
  input:is([type="radio"], [type="checkbox"]) { flex: none; margin: 0; }
  /* An option row is one paragraph with a hanging indent: the box sits in
     the indent, so its words, a linked task key and its tags flow as text and
     a wrapped line starts under the first word. A flex row made each of those
     pieces a column of its own. */
  label:has(> input:is([type="radio"], [type="checkbox"])) {
    display: flow-root; padding-inline-start: calc(13px + var(--space-2)); cursor: pointer;
  }
  label:has(> input:is([type="radio"], [type="checkbox"])) > input:is([type="radio"], [type="checkbox"]) {
    float: inline-start; margin-block-start: calc((1lh - 13px) / 2);
    margin-inline-start: calc(-13px - var(--space-2));
  }
  label:has(> input:is([type="radio"], [type="checkbox"])) + label { margin-top: var(--space-1); }
  /* A Build row's choices sit on one line, where the stacked rows' gap would lower all but the first. */
  .miko-build-choice label:has(> input) + label { margin-top: 0; }
  label:has(> input:is([type="radio"], [type="checkbox"]):checked) { color: var(--fg-1); }
  label > textarea, label > select, label > input:not([type="radio"], [type="checkbox"], [type="range"]) {
    display: block; margin-top: var(--space-1);
  }
  /* A shared card's page hides a select behind its vote buttons; the rule above would otherwise outrank its hidden. */
  label > select[hidden] { display: none; }
  label[data-miko-recommended-label]::after, label[data-miko-default-label]::after, [data-miko-recommendation] {
    content: "Recommended"; display: inline-block; color: var(--accent);
    background: var(--accent-dim); border-radius: var(--radius-pill);
    padding: 0 var(--space-2); font-family: var(--font-ui); font-size: var(--text-xs);
  }
  [data-miko-recommendation] { margin-top: var(--space-1); }
  /* On a question the captain may skip (INF-4425), the author's pick is its
     Default: the same pill with that word, and while the question is
     untouched its radio or checkbox drawn as a hollow ring in the pill's
     color, the control's own size - a square for a checkbox. Any pick in
     the question takes the ring away. */
  label[data-miko-default-label]::after { content: "${DEFAULT_WORDS}"; }
  input[data-miko-default-ring]:is([type="radio"], [type="checkbox"]) {
    appearance: none; box-sizing: border-box; width: 13px; height: 13px;
    border: 1.5px solid var(--accent); border-radius: 50%; background: transparent;
  }
  input[data-miko-default-ring][type="checkbox"] { border-radius: calc(3px * var(--corners, 1)); }
  /* What the code does now (data-miko-current, INF-3598): the same pill in
     outline only, leading the option's words, while Recommended follows them;
     each pill stays whole on its line. */
  label[data-miko-current-label]::before, [data-miko-as-built] {
    content: "${AS_BUILT_WORDS}"; display: inline-block; color: var(--fg-2);
    border: 1px solid var(--line-2); border-radius: var(--radius-pill);
    padding: 0 var(--space-2); font-family: var(--font-ui); font-size: var(--text-xs);
  }
  label[data-miko-current-label]::before { margin-inline-end: var(--space-1); white-space: nowrap; }
  label:is([data-miko-recommended-label], [data-miko-default-label])::after {
    margin-inline-start: var(--space-2); white-space: nowrap;
  }
  [data-miko-as-built] { margin-top: var(--space-1); margin-inline-end: var(--space-1); }
  /* What advice on the card picked and what the card recommended before
     (tagAdvice): each an empty element drawn from its own words, after the
     option's. The app's Recommended leads them, so the label's or mark's own
     pill gives way to it. */
  [data-miko-advice-tag]::before, [data-miko-advice-pick], [data-miko-advice-was] {
    content: attr(data-miko-words); display: inline-block; white-space: nowrap; margin-inline-start: var(--space-2);
    color: var(--fg-2); border: 1px solid var(--line-2); border-radius: var(--radius-pill);
    padding: 0 var(--space-2); font-family: var(--font-mono); font-size: var(--text-xs);
  }
  [data-miko-advice-tag="pick"]::before, [data-miko-advice-pick] { color: var(--fg-1); background: var(--bg-3); border-color: var(--fg-3); }
  [data-miko-advice-tag="recommended"]::before { display: none; }
  :is(label[data-miko-recommended-label], label[data-miko-default-label], [data-miko-tradeoff-recommended], [data-miko-tradeoff-default]) [data-miko-advice-tag="recommended"]::before {
    content: "Recommended"; display: inline-block; color: var(--accent); background: var(--accent-dim); border-color: transparent;
  }
  :is(label[data-miko-default-label], [data-miko-tradeoff-default]) [data-miko-advice-tag="recommended"]::before { content: "${DEFAULT_WORDS}"; }
  label:has(> [data-miko-advice-tag])::after { content: none; }
  :is([data-miko-advice-pick], [data-miko-advice-was]) { margin: var(--space-1) var(--space-1) 0 0; white-space: normal; }
  /* The tradeoff chart (docs/card-authoring.md, "The tradeoff chart"),
     drawn from the author's table marked data-miko-tradeoff: each option one
     mark that a press picks, the question's own option picked with it. Two
     headings are one plane, the first up and the second across; three or
     more are a small radar on each option. Outward, up and right are always
     more of a heading. The recommended option's mark takes the accent, and
     the picked one its ring filled and an accent border. */
  [data-miko-tradeoff-chart] { margin: var(--space-2) 0; }
  /* A charted option shows once, on the chart: its label and control leave
     view but stay in the form, so the keyboard still reaches and picks it,
     and the chart draws the focus. */
  :is(label, input)[data-miko-tradeoff-charted] {
    position: absolute; width: 1px; height: 1px; margin: 0; padding: 0; overflow: hidden;
    clip-path: inset(50%); white-space: nowrap; border: 0;
  }
  label[data-miko-tradeoff-charted] + br { display: none; }
  [data-miko-tradeoff-pick][data-miko-tradeoff-focused] { box-shadow: var(--focus-ring); }
  [data-miko-tradeoff-pick] {
    cursor: pointer; border: 1px solid var(--line-1); border-radius: var(--radius-m);
    background: var(--bg-1); color: var(--fg-2);
  }
  [data-miko-tradeoff-ring] {
    display: inline-block; box-sizing: border-box; width: 11px; height: 11px; margin-inline-end: var(--space-1);
    border: 1.5px solid var(--field-line, var(--line-2)); border-radius: 50%; vertical-align: -1px;
  }
  [data-miko-tradeoff-picked] [data-miko-tradeoff-ring] { border: 3.5px solid var(--accent); }
  [data-miko-tradeoff-ring="box"] { position: relative; border-radius: calc(3px * var(--corners, 1)); }
  [data-miko-tradeoff-picked] [data-miko-tradeoff-ring="box"] { border: 1.5px solid var(--accent); background: var(--accent); }
  [data-miko-tradeoff-picked] [data-miko-tradeoff-ring="box"]::after {
    content: ""; position: absolute; inset-inline-start: 2.5px; inset-block-start: 0.5px; width: 3px; height: 5.5px;
    border: solid var(--bg-0); border-width: 0 1.5px 1.5px 0; transform: rotate(45deg);
  }
  [data-miko-tradeoff-current] [data-miko-tradeoff-words]::before {
    content: "${AS_BUILT_WORDS}"; display: inline-block; margin-inline-end: var(--space-1); white-space: nowrap;
    color: var(--fg-2); border: 1px solid var(--line-2); border-radius: var(--radius-pill);
    padding: 0 var(--space-2); font-family: var(--font-ui); font-size: var(--text-xs);
  }
  :is([data-miko-tradeoff-recommended], [data-miko-tradeoff-default]) [data-miko-tradeoff-words]::after {
    content: "Recommended"; display: inline-block; margin-inline-start: var(--space-2); white-space: nowrap;
    color: var(--accent); background: var(--accent-dim); border-radius: var(--radius-pill);
    padding: 0 var(--space-2); font-family: var(--font-ui); font-size: var(--text-xs);
  }
  [data-miko-tradeoff-default] [data-miko-tradeoff-words]::after { content: "${DEFAULT_WORDS}"; }
  [data-miko-tradeoff-pick] [data-miko-tradeoff-words]:has(> [data-miko-advice-tag])::after { content: none; }
  [data-miko-tradeoff-chart="radar"] {
    display: grid; gap: var(--space-2);
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr));
  }
  [data-miko-tradeoff-chart="radar"] > [data-miko-tradeoff-pick] {
    display: flex; flex-direction: column; align-items: center; gap: var(--space-1); padding: var(--space-2);
  }
  [data-miko-tradeoff-chart="radar"] svg { display: block; max-width: 100%; height: auto; overflow: visible; }
  [data-miko-tradeoff-chart="radar"] p { margin: 0; align-self: stretch; }
  [data-miko-tradeoff-chart] text {
    font-family: var(--font-ui); font-size: 11px; fill: var(--fg-3);
  }
  [data-miko-tradeoff-grid] { fill: none; stroke: var(--line-1); }
  [data-miko-tradeoff-shape] {
    fill: var(--fg-3); fill-opacity: 0.2; stroke: var(--fg-1); stroke-width: 1.75; stroke-linejoin: round;
  }
  [data-miko-tradeoff-dot] { fill: var(--fg-2); }
  :is([data-miko-tradeoff-recommended], [data-miko-tradeoff-default]) [data-miko-tradeoff-shape] {
    fill: var(--accent-dim); fill-opacity: 1; stroke: var(--accent); stroke-width: 2;
  }
  :is([data-miko-tradeoff-recommended], [data-miko-tradeoff-default]) [data-miko-tradeoff-dot] { fill: var(--accent); }
  [data-miko-tradeoff-axis] {
    font-family: var(--font-ui); font-size: var(--text-xs); color: var(--fg-3);
  }
  [data-miko-tradeoff-axis="up"]::before { content: "\\2191\\00a0"; }
  [data-miko-tradeoff-axis="across"] { text-align: end; }
  [data-miko-tradeoff-axis="across"]::after { content: "\\00a0\\2192"; }
  [data-miko-tradeoff-plane] {
    display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); margin: var(--space-1) 0;
    border-inline-start: 1.5px solid var(--fg-3); border-block-end: 1.5px solid var(--fg-3);
  }
  [data-miko-tradeoff-cell] {
    display: flex; flex-direction: column; justify-content: center; gap: var(--space-1);
    min-height: calc(2lh + var(--space-3)); padding: var(--space-1);
    border-inline-end: 1px dashed var(--line-1); border-block-start: 1px dashed var(--line-1);
  }
  [data-miko-tradeoff-cell] > [data-miko-tradeoff-pick] {
    padding: var(--space-1) var(--space-2); font-size: var(--text-sm); overflow-wrap: break-word;
  }
  [data-miko-tradeoff-cell] [data-miko-tradeoff-words]::before, [data-miko-tradeoff-cell] [data-miko-tradeoff-words]::after, [data-miko-tradeoff-cell] [data-miko-advice-tag]::before {
    white-space: normal; max-width: 100%;
  }
  /* A narrow plane's cells are too slim for a pill or a ring: a tag becomes
     small words beside the option's, broken only between words, and a pick
     shows by its accent border alone. */
  [data-miko-tradeoff-plane] { container-type: inline-size; }
  @container (max-width: 480px) {
    [data-miko-tradeoff-cell] > [data-miko-tradeoff-pick] { padding: var(--space-1); }
    [data-miko-tradeoff-cell] [data-miko-tradeoff-words]::before, [data-miko-tradeoff-cell] [data-miko-tradeoff-words]::after, [data-miko-tradeoff-cell] [data-miko-advice-tag]::before {
      padding: 0; border: 0; background: none; font-size: 10px;
    }
    [data-miko-tradeoff-cell] [data-miko-tradeoff-words]::before { display: inline; white-space: nowrap; }
    [data-miko-tradeoff-cell] [data-miko-tradeoff-ring] { display: none; }
    [data-miko-tradeoff-cell] [data-miko-tradeoff-words]::after, [data-miko-tradeoff-cell] [data-miko-advice-tag]:not([data-miko-advice-tag="recommended"])::before,
    [data-miko-tradeoff-cell] :is([data-miko-tradeoff-recommended], [data-miko-tradeoff-default]) [data-miko-advice-tag="recommended"]::before { display: block; margin: 0; background: none; }
  }
  [data-miko-tradeoff-recommended][data-miko-tradeoff-pick], [data-miko-tradeoff-default][data-miko-tradeoff-pick] { border-color: var(--accent-dim); }
  [data-miko-tradeoff-pick][data-miko-tradeoff-picked] { border-color: var(--accent); color: var(--fg-1); }
  [data-miko-tradeoff-x="1"] { grid-column: 1; } [data-miko-tradeoff-x="2"] { grid-column: 2; } [data-miko-tradeoff-x="3"] { grid-column: 3; }
  [data-miko-tradeoff-y="3"] { grid-row: 1; } [data-miko-tradeoff-y="2"] { grid-row: 2; } [data-miko-tradeoff-y="1"] { grid-row: 3; }
  details[data-miko-tradeoff-table] { margin: var(--space-1) 0 var(--space-2); }
  textarea { width: 100%; min-height: 64px; resize: vertical; }
  /* A question's Something else row (FI3-1002): the field the bridge opens
     under it while it is picked - one line, growing to three - indented to
     the row's words, or full width under a select. */
  textarea[data-miko-write-in-field] {
    display: block; min-height: 0; max-height: calc(3lh + 2 * var(--space-1) + 2px);
    margin: var(--space-1) 0 0; margin-inline-start: calc(13px + var(--space-2)); width: calc(100% - 13px - var(--space-2));
    padding: var(--space-1) var(--space-3); font-size: var(--text-sm); line-height: var(--leading-body);
    resize: none; field-sizing: content;
  }
  textarea[data-miko-write-in-field="select"] { margin-inline-start: 0; width: 100%; }
  textarea[data-miko-write-in-field][hidden] { display: none; }
  textarea[data-miko-write-in-field][aria-invalid="true"] { border-color: var(--warn); }
  /* Its count from 80% of the limit, above the field at its end edge; past the limit, the warning. */
  [data-miko-write-in-count] {
    display: block; margin: var(--space-1) 0 0; text-align: end; line-height: var(--leading-body);
    font-family: var(--font-mono); font-size: var(--text-xs); color: var(--fg-3);
  }
  [data-miko-write-in-count][data-miko-band="over"] { color: var(--warn); }
  [data-miko-write-in-count][hidden] { display: none; }
  button, [data-miko-action] {
    font-family: var(--font-ui); font-size: var(--text-sm); font-weight: 500;
    color: var(--fg-1); background: transparent; border: 1px solid var(--line-2);
    border-radius: var(--radius-m); padding: var(--space-1) var(--space-3); cursor: pointer;
    transition: background var(--dur-fast) var(--ease-out);
  }
  /* A tab takes no corners from the button above: an author's underline under its words
     would bend up at both ends (design skill readme, "Accent edges"). */
  [role="tab"] { border-radius: 0; }
  /* A disabled button, such as one in a past card's body, dims as the
     card's disabled footer buttons do and takes no hover. :where keeps the
     hover rule's specificity, so an author's own hover still wins. */
  button:where(:not(:disabled)):hover, [data-miko-action]:where(:not(:disabled)):hover { background: var(--bg-3); }
  button:disabled { color: var(--fg-3); border-color: var(--line-1); cursor: default; }
  :focus-visible { outline: none; box-shadow: var(--focus-ring); }
`;

let cached: string | undefined;

/** The whole frame stylesheet; built once, identical for every frame. */
export function frameStylesheet(): string {
  cached ??= [
    colorsCss,
    typographyCss,
    spacingCss,
    effectsCss,
    scrollbarsCss,
    revealsCss,
    frameFontFaces(),
    FRAME_BASE_STYLE,
  ].join("\n");
  return cached;
}

/**
 * The base of a PANEL drawn in the frame realm (one plugin vehicle, Phase A
 * item 4). Not FRAME_BASE_STYLE: that one dresses the bare markup of an
 * agent's card body and a template, and would restyle the library's own
 * elements (every `<button>`, `<input>`, heading). A panel is built from the
 * library, so its document gives it exactly the context the app's window
 * gives a panel in-process - the app body's type (typography.css, carried
 * in the tokens) under the side panel body's size, leading and color
 * (SidePanelChrome's `[data-side-panel-body]`) - over a transparent page,
 * and nothing more. That is what lets one panel paint the same pixels in
 * either realm.
 */
export const PANEL_BASE_STYLE = `
  html, body { margin: 0; padding: 0; background: transparent; }
  body {
    /* The panel body in the window is a scroll container, so the margins of
       a panel's first and last element stay inside it; the frame's body
       holds them the same way, and the height the bridge reports is the
       whole panel. */
    display: flow-root;
    font-size: var(--text-sm);
    line-height: var(--leading-body);
    color: var(--fg-2);
  }
  /* The window's own focus ring (design/styles.css), for a control in the panel. */
  :where(:focus-visible) { outline: none; box-shadow: var(--focus-ring); }
`;

let cachedPanel: string | undefined;

/**
 * Auto-height panels scroll in their host, not their document. Suppressing
 * the document scrollbar before the first measurement prevents fluid content
 * from settling at a narrower width after the initially small viewport
 * overflows. Fill panels retain their document's own scrolling policy.
 */
const PANEL_AUTO_HEIGHT_STYLE = "html { overflow-y: hidden; }";

/**
 * A fill page is as tall as its frame, which its host sizes, so a panel can
 * fill it edge to edge and scroll on its own (`height: 100%` on its root): a
 * card of `fill` height keeps its own top row and foot in place that way.
 */
const PANEL_FILL_STYLE = `html, body, #${PANEL_ROOT_ID} { height: 100%; }`;

export function panelStylesheet(autoHeight = false): string {
  cachedPanel ??= [
    colorsCss,
    typographyCss,
    spacingCss,
    effectsCss,
    scrollbarsCss,
    revealsCss,
    frameFontFaces(),
    PANEL_BASE_STYLE,
  ].join("\n");
  return `${cachedPanel}\n${autoHeight ? PANEL_AUTO_HEIGHT_STYLE : PANEL_FILL_STYLE}`;
}
