import type { CoreInvokeChannel, InvokeRequest, InvokeResponse } from "@shared/ipc";
import type { CoreServices } from "../coreServices";
import { renameProject } from "./projectRename";

type ProjectHandlers = {
  [C in Extract<CoreInvokeChannel, `miko:projects:${string}`>]: (
    ...args: InvokeRequest<C>
  ) => Promise<InvokeResponse<C>> | InvokeResponse<C>;
};

/** The core dispatcher validates requests and authority before these calls. */
export function projectHandlers(
  services: Pick<
    CoreServices,
    "taskProtocol" | "repos" | "tasks" | "tagging" | "firstmate" | "captainPlaces"
  >,
): ProjectHandlers {
  return {
    "miko:projects:list": () => services.taskProtocol.projectsRead(),
    "miko:projects:rename": (projectId, name) => renameProject(services, projectId, name),
    "miko:projects:tags": (change) => services.tasks.changeProjectTags(change),
    // Automatic tagging starts after the record opens; until then no check has counts.
    "miko:projects:tag-checks": (read) => services.tagging?.tagger.views(read) ?? [],
    "miko:projects:tag-check": (change) => {
      if (!services.tagging) throw new Error("Miko Crew is still starting.");
      return services.tagging.tagger.change(change);
    },
    // The press, never the words, adds the note: the words are the person's own message.
    "miko:projects:suggest-tags": async ({ projectId, words }) => {
      if (!services.tagging) return { ok: false as const, refused: "starting" as const };
      const facts = services.tagging.tagger.suggestion(projectId);
      if (typeof facts === "string") return { ok: false as const, refused: facts };
      const captainPlace = services.captainPlaces.place();
      await services.firstmate.converse({
        text: words,
        captainText: words.trim(),
        tagSuggestion: facts,
        ...(captainPlace ? { captainPlace } : {}),
      });
      return { ok: true as const };
    },
  };
}
