import { join } from "node:path";
import type { HostCapabilities } from "../host";

/** Where the app's own task commands lie: beside the packaged app, or in this source (docs/axi-commands.md). */
export function axiBinDirOf(app: HostCapabilities["app"]): string {
  return app.packaged
    ? join(app.resourcesDir, "axi-bin")
    : join(app.appDir, "resources", "axi-bin");
}
