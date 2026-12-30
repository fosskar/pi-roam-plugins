# Automation

Schedules that wake a session's agent on a timer, or once at a time.

- **Ask the agent**: "check the backups every day", "remind me in 2 hours". It makes a schedule in its own session. Each run
  sends the task there, and the agent's answer is the report.
- **Automations** in the Coding sidebar lists every schedule. "…" has its task and times, Pause, Run now and Delete.
- **Notifications**: a report is a new answer, so `fosskar.notifications` tells it like any other, a run with nothing new too.
- An interval is 15 minutes to 365 days. A session has at most 20 schedules.
- Runs missed while Pi was down run once, not once each. An archived session's runs are skipped.

## Limits

- An interval is a fixed length: "every day at 9" moves by an hour when summer time starts or ends.
- Only a session's main agent makes schedules, a subagent can't.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
```

After [badlogic/pi-roam-automation](https://github.com/badlogic/pi-roam-automation), MIT: `LICENSE`.
