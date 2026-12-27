/**
 * Whether a crewmate reads what the person said and pressed across tasks:
 * the `conversation` tool, and the `sql` views of cards, answers, card
 * threads and the person's messages. Upstream serves both; Miko Crew does not,
 * so a crewmate reads no more than it did before. Only this constant turns it
 * on: no setting, record, message or paired computer does.
 */
export const CREW_READS_CONVERSATION: boolean = false;
