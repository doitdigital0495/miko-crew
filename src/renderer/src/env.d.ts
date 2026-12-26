import type { FirstmateApi } from "@shared/windowApi";

declare global {
  interface Window {
    mikocrew: FirstmateApi;
    /** The same API under its first name. */
    firstmate: FirstmateApi;
  }
}
