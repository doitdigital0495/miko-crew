import type { ChangePresentationRecord } from "@shared/changePresentation";
import { hasChangeRequests } from "@shared/forge";
import { changeRequestHost } from "@shared/forgeKinds";
import { appTool } from "../axi/appToolWords";
import {
  type Forge,
  type ForgeChange,
  PROJECT_TEXT_WITH_AROUND,
  placeProjectText,
  presentationLines,
  standingProjectText,
} from "../forge";

/** The project text the app last left beside the published story; none before a publication. */
export function publishedProjectText({ published, revisions }: ChangePresentationRecord): string {
  return (
    published?.projectText ??
    revisions.find((saved) => saved.revision === published?.revision)?.projectText ??
    ""
  );
}

/**
 * Whether a write of the story's project text landed. A write of project text alone leaves the region
 * as it was, so only that text tells; a person's later change to it does not undo a write.
 */
export function projectTextLanded(
  found: ForgeChange,
  ledger: ChangePresentationRecord,
  publication: NonNullable<ChangePresentationRecord["published"]>,
  taskId: string,
  forge: Forge,
): boolean {
  const written = [publication.region, ledger.published?.region];
  const sent =
    ledger.published &&
    publication.projectText !== undefined &&
    presentationLines(ledger.published.region) === presentationLines(publication.region)
      ? placeProjectText(
          found.body ?? "",
          { previous: publishedProjectText(ledger), next: publication.projectText },
          taskId,
          changeRequestHost(forge.kind)?.quickActions ?? false,
          written,
        )
      : undefined;
  return sent === undefined || sent === presentationLines(found.body ?? "");
}

/**
 * What a publication says of the story's project text beside it. Missing lines are named and never
 * added again: the record cannot tell lines a person took away from lines a home before INA-534
 * recorded and never sent. Earlier lines a story no longer names stay, so they are named too.
 */
export function projectTextNote(
  record: ChangePresentationRecord | undefined,
  taskId: string,
  forge: Forge,
  change: ForgeChange,
): { missing: boolean; said: string } {
  const published = record?.published;
  if (!record || !published || !hasChangeRequests(forge.kind)) return { missing: false, said: "" };
  const quickActions = changeRequestHost(forge.kind)?.quickActions ?? false;
  const standing = (text: string) =>
    standingProjectText(change.body ?? "", text, taskId, quickActions, [published.region]);
  const story = record.revisions.find((saved) => saved.revision === published.revision);
  if (story?.projectText.trim())
    return standing(story.projectText) !== undefined
      ? { missing: false, said: "" }
      : {
          missing: true,
          // i18n-exempt: a crewmate's tool answer, served to a model.
          said: `The description lacks the story's projectText. The app has it on record as published, so it did not add it again. If it belongs there, call ${appTool("open_change")} with the same presentation and around: ${PROJECT_TEXT_WITH_AROUND}`,
        };
  const kept = standing(publishedProjectText(record));
  return {
    missing: false,
    said: kept
      ? // i18n-exempt: a crewmate's tool answer, served to a model.
        `The story names no projectText, so the lines published before still stand around it:\n${kept}\nTo take them away, call ${appTool("open_change")} with the same presentation and around: from is those lines and to is empty.`
      : "",
  };
}
