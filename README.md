# Pi Roam Plugins

A collection of plugins for [Pi Roam](https://pi.dev).

## Plugins

| Folder | Plugin ID | Title | Description |
| --- | --- | --- | --- |
| `automation/` | `fosskar.automation` | Automation | Schedules that wake a session's agent on a timer or once at a time: the agent sets them up, each run's answer is its report, and the Coding sidebar lists them. |
| `homelab/` | `fosskar.homelab` | Homelab | Machines and alerts of a NixOS homelab: the fleet from nixfiles, live health from Grafana and Gatus, and a button that starts an agent session to investigate. |
| `live-rail/` | `fosskar.live-rail` | Live sidebar | The Coding sidebar by project: in each, the sessions that need you, are done or work now first, then the latest others. |
| `netbird-share/` | `fosskar.netbird-share` | Share via NetBird | Public invite links to this Pi through your own NetBird proxy, beside the normal Share. |
| `notifications/` | `fosskar.notifications` | Notifications | Desktop notifications from the browser when a session needs you, finishes or fails while you are not looking at Pi. |
| `orchestrator/` | `fosskar.orchestrator` | Orchestrator | Adds coordinator instructions to any Coding session named Orchestrator so it delegates work to subagents. |
| `session-titles/` | `fosskar.session-titles` | Session titles | Names each new session with a short title its own model writes from the first message, in place of that message's first words. |
| `voice/` | `fosskar.voice` | Voice | Hands-free live voice mode in sessions, dictation in every message box, and answers read aloud with your own speech servers. |

See each plugin's `README.md` for details and configuration.

## Development

```bash
npm install --ignore-scripts
npm run check
npm test
npm run test:page
```

## License

MIT
