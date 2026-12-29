/**
 * The file of a task's folder that keeps its stops (`taskStops.ts`), on its
 * own so the record's walk, which a worker thread's module loads
 * (`standby/lookThread.ts`), does not also load the message catalog.
 */
export const STOPS_FILE_NAME = "stops.json";
