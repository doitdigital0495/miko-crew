# Privacy

Miko Crew runs on your own computers and your own AI subscriptions. It needs no account with this project, and your work does not pass through it.
This statement covers Miko Crew's release builds from this repository. Miko Crew is based on Infinitary and is not made by Infinitary Labs, Inc.

## Where your work goes

- **Your model provider.** The prompts and files a task needs go straight from your computer to the provider you signed in with.
- **GitHub or GitLab**, for a project that lives there, through your own sign-in.
- **Your other computers**, which you add yourself and which reach each other over your own private network.

## What this project receives

- **Feedback you publish.** `/feedback` writes a problem or an idea, with the app's diagnostics and no personal details, and shows it to you whole. With a GitHub sign-in, your words reach this repository's public issues only when you press publish on the draft's card. Without one, the app gives a link to this repository's issue form with the draft already in the link's address, so opening that link sends the draft to GitHub; it becomes a public issue only when you submit the form.
- **Searching for similar issues.** Before you approve a draft, the crewmate searches this repository's public issues for a few words describing the problem. They go to GitHub, through your sign-in when you have one, and the app first refuses words that name your accounts, computers or projects.
- **Updates.** A Mac or Linux copy installed from a release asks the release feed of the computer where your first mate lives, and tells it, with no ID, whether the copy already checked today and this month. A Windows copy reads that feed without the mark. A copy run from source sends no mark. Miko Crew does not check another project’s Homebrew tap.
- **Diagnostics.** The app has a Diagnostics switch for anonymous usage events. Whether any leave depends on the destination the running app resolves: one set when the build was made, or one set in the app's environment at launch. With no destination, or with the `INFINITARY_TELEMETRY` setting turned off, nothing leaves. Miko Crew's own release builds are meant to have no built-in destination, and Settings, Sharing shows the one in effect. The events go to that destination's operator, who is not necessarily this project. Both a host and a site ID must be set.
- **Reports from a phone.** **Report**, on a card or a first mate's reply on a paired Android phone, iPhone or iPad, sends what you chose: the reason, whether it was a card or a reply, whether the first mate or a crewmate wrote it, the model provider, the kind of phone or tablet and the app version, under a random ID made for that report. It never sends the words or your work. It goes to the same destination as Diagnostics, even with the Diagnostics switch off; with no destination, or with Diagnostics turned off by an administrator's policy, nothing is sent.
- **Starter models.** At startup and about once a day the app reads the default model levels from the home feed. It sends no account, model choice or install ID with this request.
- **Android notifications.** If you turn them on, your first mate sends sealed notification data to the private relay on the home computer. The relay uses Google Firebase Cloud Messaging to reach your Android phone. The relay and Google see the delivery token, but only your phone can open the notification.

## Services that still run on Infinitary's side

For now, Miko Crew keeps using these services of Infinitary Labs, Inc.:

- **GitHub sign-in.** The app's GitHub sign-in uses Infinitary Labs' GitHub app. Your sign-in goes between your computer and GitHub; the app's maker never receives it.

## Questions

Open an issue in this repository. For a security problem, use GitHub's private vulnerability reporting, as [CONTRIBUTING.md](CONTRIBUTING.md) says.
