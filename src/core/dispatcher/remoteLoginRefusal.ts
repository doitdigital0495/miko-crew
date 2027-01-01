import type { RemoteLoginRefusedAnswer } from "@shared/remoteLogin";
import { RemoteLoginRefusedError } from "../devices/remoteLogin";

/**
 * Remote Login refusals always carry their typed kind and lines; other failures reject.
 * `uncertain` goes only to a caller that sent a field of the same contract change
 * (`joined-ubuntu-update`), since an older view's strict reader refuses it.
 */
export async function refusalAsAnswer<T>(
  run: () => Promise<T>,
  readsUncertain = false,
): Promise<T | RemoteLoginRefusedAnswer> {
  try {
    return await run();
  } catch (caught) {
    if (caught instanceof RemoteLoginRefusedError)
      return {
        refused: caught.refusal,
        lines: [...caught.lines],
        ...(readsUncertain && caught.uncertain ? { uncertain: true as const } : {}),
      };
    throw caught;
  }
}
