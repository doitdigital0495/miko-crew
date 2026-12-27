# The freeze notice offers a card, whatever a standing direction says

Both freeze wakes (the version summary and a saved single incident) tell the first mate:

- After judging that investigation is worthwhile, it tells the captain once and offers a stall-diagnosis fix task on a decision card.
- It files or starts nothing before the captain's choice.

A standing direction does not start that task by itself.
This revision's other wording, which lets a direction start the task with no card and hands the notice to an open task, is off in Miko Crew (`STALL_DIRECTION_STARTS` in `src/core/orchestrator/noticeWakes.ts`).
The wake's words are the ones served before this revision.
