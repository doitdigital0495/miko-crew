# Memory while the Android journeys run

`scripts/android-journeys.ts` builds once before its first class ("The Android check on request" in `docs/testing.md`).
After that build it stops the build's Gradle and Kotlin daemons,
which would otherwise hold memory beside an emulator given up to 8 GB on a hosted runner of about 16 GB.
A kit class starts them again.
They register under `android/.gradle/journey-daemons` in the checkout,
so another checkout's builds on the same computer keep theirs.

While the journeys run on Linux, the job's log gives the computer's free memory and swap every 15 seconds, in lines starting with `memory free`.
