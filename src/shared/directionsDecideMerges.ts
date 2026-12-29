/**
 * The one switch for upstream letting a saved standing direction decide
 * merging, which Miko Crew did not (docs/fork-brand.md). Off: the app never
 * approves, merges or approves again from a direction, no task's autonomy is
 * turned on from one, the decision use is not offered in Settings, no tool
 * takes a direction for a new task's asks, and a saved approval a direction
 * issued is refused. A constant on purpose: no setting, environment value,
 * saved record or message reaches it, and only the captain's decision, as a
 * code change, turns it on.
 */
export const DIRECTIONS_DECIDE_MERGES: boolean = false;

/** `schema` as it is served: without the inputs only the switch above offers. */
export function withoutDirectionInputs<T extends { properties: object }>(
  schema: T,
  names: readonly string[],
): T {
  if (!DIRECTIONS_DECIDE_MERGES)
    for (const name of names) delete (schema.properties as Record<string, unknown>)[name];
  return schema;
}
