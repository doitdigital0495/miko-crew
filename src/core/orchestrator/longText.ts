import * as m from "@shared/i18n/messages.generated";
import { escapeCardText } from "./cardText";

/**
 * A text too long for a host card, folded under its `start` with a line saying
 * how many characters open: a call's input on an approval card, a command on a
 * Secrets card. `mark` is its `data-miko-fold`, so one the person opened stays
 * open when the card is drawn again.
 */
export function longText(text: string, start: string, mark: string, look = ""): string {
  return [
    `<details class="miko-ask-long${look ? ` ${look}` : ""}" data-miko-fold="${escapeCardText(mark)}"><summary>`,
    `<span class="miko-ask-start">${escapeCardText(start)}</span>`,
    `<span class="miko-ask-all">${escapeCardText(m.cardAskShowAll({ count: [...text].length }))}</span>`,
    `<span class="miko-ask-less">${escapeCardText(m.cardAskedShowLess())}</span>`,
    `</summary><div>${escapeCardText(text)}</div></details>`,
  ].join("");
}
