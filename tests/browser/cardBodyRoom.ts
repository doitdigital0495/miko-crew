import type { Card } from "@shared/cards";
import { expect } from "vitest";
import { page } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, bodyDrawn, inCardBody, SHOWN_ENTRY } from "./stack";
import { openWindow } from "./window";

/**
 * The card from issue #627, as the card-body-room tests show it: an intake
 * round's wide decision with three questions, three notes files and three
 * choices, and the shown card's parts as they read them.
 */

export const TITLE = "Eight outside ideas wait for your pick on a plan step";
export const TASK_TITLE = "Outside intake round";
export const BODY = `<p>Eight outside ideas need your pick on a plan step. Their first replies already wait with the send task, so only the plan step is yours to choose.</p>

<p class="miko-muted">Each plan would be an app change, exposed to everyone who uses Miko Crew.</p>

<section>
<h3><span class="miko-mono">#380</span> Outside events to the task that needs them</h3>
<p>The reporter wants events, such as notes from their own program, to reach a task as they arrive, filtered by source, without a watch that ends.</p>
<p>Today each event goes to the first mate. Program notes cannot be filtered, and a task held for an event resumes once, at the first one.</p>
<p class="miko-muted">I recommend start: the gap is clear, and the plan can build on the existing event rules.</p>
<fieldset>
<legend>Plan step for #380</legend>
<label><input type="radio" name="o380" value="start" required data-miko-recommended> Start: plan it now</label>
<label><input type="radio" name="o380" value="later"> Later: file it, start when you choose</label>
<label><input type="radio" name="o380" value="skip"> Skip: reply that it is declined</label>
<label><input type="radio" name="o380" value="welcome"> Welcome: reply that a pull request is welcome</label>
<label><input type="radio" name="o380" value="" data-miko-write-in> Something else</label>
</fieldset>
</section>

<section>
<h3><span class="miko-mono">#597</span> A card whose subject was settled elsewhere</h3>
<p>The reporter wants to remove a decision card that no longer applies without picking a stale answer, and to free the work waiting on it.</p>
<p>Today a reply under the card lets its author withdraw it, which frees the work. Decline answers no to every choice.</p>
<p class="miko-muted">I recommend later: replying already works, and the project decided cards get no Dismiss button.</p>
<fieldset>
<legend>Plan step for #597</legend>
<label><input type="radio" name="o597" value="start" required> Start: plan it now</label>
<label><input type="radio" name="o597" value="later" data-miko-recommended> Later: file it, start when you choose</label>
<label><input type="radio" name="o597" value="skip"> Skip: reply that it is declined</label>
<label><input type="radio" name="o597" value="welcome"> Welcome: reply that a pull request is welcome</label>
<label><input type="radio" name="o597" value="" data-miko-write-in> Something else</label>
</fieldset>
</section>

<section>
<h3><span class="miko-mono">#614</span> Published packages for ARM64 Linux</h3>
<p>The reporter wants an installable ARM64 Linux package for an Asahi Mac running Omarchy, and possibly the Arch recipe.</p>
<p>That work is already under way, with the Arch and Nix recipes waiting behind it.</p>
<p class="miko-muted">I recommend start: it plans nothing new and only gives #614 a waiting task tied to that work.</p>
<fieldset>
<legend>Plan step for #614</legend>
<label><input type="radio" name="o614" value="start" required data-miko-recommended> Start: tie it to the running work now</label>
<label><input type="radio" name="o614" value="later"> Later: file it, start when you choose</label>
<label><input type="radio" name="o614" value="skip"> Skip: reply that it is declined</label>
<label><input type="radio" name="o614" value="welcome"> Welcome: reply that a pull request is welcome</label>
<label><input type="radio" name="o614" value="" data-miko-write-in> Something else</label>
</fieldset>
</section>

<details>
<summary>What each pick files</summary>
<ol>
<li>Start files one plan follow-up that the first mate starts now; later files one it leaves until you ask.</li>
<li>Either way the first mate files the issue's waiting task, so the reporter hears when the work ends.</li>
</ol>
</details>`;
export const FILES = [
  { name: "issue-380-notes.txt", bytes: 2_400 },
  { name: "issue-597-notes.txt", bytes: 1_900 },
  { name: "issue-614-notes.txt", bytes: 3_100 },
];
export const ACTIONS = [
  { id: "next-round", label: "Ask again next round" },
  { id: "recommended", label: "Take every recommendation" },
  { id: "send", label: "Send these picks", default: true },
];
export const shown = (selector: string) =>
  document.querySelector<HTMLElement>(`${SHOWN_ENTRY} ${selector}`);
export const card = () => shown("[data-response-card]") as HTMLElement;
export const part = (selector: string) => card().querySelector<HTMLElement>(`:scope > ${selector}`);
export const box = (element: Element) => element.getBoundingClientRect();
export const frames = async (count: number) => {
  for (let i = 0; i < count; i++) await new Promise((done) => requestAnimationFrame(done));
};

/**
 * Where the footer's count and Decline stand, how many rows the buttons' row
 * takes, and whether its buttons fit one row at their whole labels' widths.
 */
export function footer() {
  const comment = part("[data-card-comment-row]") as HTMLElement;
  const actions = part("[data-card-actions]") as HTMLElement;
  const buttons = [...actions.querySelectorAll("button")];
  const tops = new Set(buttons.map((b) => Math.round(box(b).top)));
  const field = comment.querySelector("[data-card-reply]") as HTMLElement;
  const style = getComputedStyle(actions);
  const room =
    actions.clientWidth -
    Number.parseFloat(style.paddingInlineStart) -
    Number.parseFloat(style.paddingInlineEnd);
  const oneRow =
    buttons.reduce((sum, b) => sum + box(b).width, 0) +
    Number.parseFloat(style.columnGap) * (buttons.length - 1);
  return {
    lifted: comment.querySelector("[data-card-declines]") !== null,
    countLifted: comment.querySelector("[data-card-footer-queue]") !== null,
    rows: tops.size,
    fits: oneRow <= room + 0.5,
    field: box(field).width,
  };
}

/** The issue's card, open in the default window with its words drawn. */
export async function openIssueCard() {
  const home = subscribed(
    await seededHome({
      title: TITLE,
      taskTitle: TASK_TITLE,
      body: BODY,
      files: FILES,
      actions: ACTIONS,
    }),
  );
  const bridge = fakeBridge(home);
  answerStack(bridge, home);
  bridge.answer("miko:cards:saved-files", { files: [], batch: null });
  await page.viewport(1200, 800);
  await openWindow(bridge);
  await expect.element(page.getByRole("region", { name: TITLE, exact: true })).toBeVisible();
  await bodyDrawn(TITLE);
  const lineHeight = await inCardBody(TITLE, () =>
    Number.parseFloat(getComputedStyle(document.querySelector("p") as Element).lineHeight),
  );
  const shownCard = (home["miko:cards:list"] as Card[]).find(
    (each) => each.title === TITLE,
  ) as Card;
  return { bridge, lineHeight, shownCard };
}
