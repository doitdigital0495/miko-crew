/**
 * What a crewmate's `tasks` word search reaches. The fork keeps the person's
 * words for the first mate alone (`CREW_READS_CONVERSATION`), and the review of
 * the upstream 0.8.25 merge found the new word index handing them to any
 * crewmate that searched for one.
 */
import { expect, it } from "vitest";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  reportTurn,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";

fakeCrewTimersEachTest();

it("finds another task by what its crewmate reported, never by what the person answered on its card", async () => {
  const crew = fakeCrewmate();
  const { supervisor, tasks, specs } = setup(crew);
  const started = async (title: string) => {
    await supervisor.intake.commission({ title, intent: intentOf("find it") });
    await tick();
    const row = tasks.list().find((task) => task.title === title);
    const spec = specs.find((each) => each.taskId === row?.id);
    if (!row || !spec) throw new Error(`The task ${title} did not start`);
    return { row, spec };
  };
  const asking = await started("Chart the harbour");
  const other = await started("Paint the lighthouse");
  await reportTurn(crew, other.row.id, "The scaffolding stands.");
  const cardId = supervisor.cards.emitCrewmateCard(
    other.row.id,
    { title: "Lighthouse colors", body: "<p>Two colors fit.</p>", actions: [] },
    "Paint the lighthouse",
    "model",
  );
  supervisor.cards.addMessage(cardId, "captain", "Use vermilion on the lantern.");
  const found = async (text: string) =>
    (await asking.spec.onQueryTasks?.({ text }))?.rows.map((row) => row.key);

  expect(await found("scaffolding")).toEqual([other.row.key]);
  expect(await found("vermilion")).toEqual([]);
  // The word is in the index: the first mate's search, which has no fence, finds it.
  expect(tasks.select({ text: "vermilion", limit: 5, skip: 0 }).ids).toEqual([other.row.id]);
});
