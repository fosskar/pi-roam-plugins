# Homelab

The machines and alerts of a NixOS homelab: the fleet from nixfiles, live health from Grafana and Gatus, and a button
that starts an agent session to investigate.

- **Sources**: every 60 seconds it reads metrics and alerts through Grafana, checks from Gatus, and hardware from Beszel
  (the file nixfiles' homepage publishes, so no sign-in; it also fills in machines Grafana doesn't know, such as `ap`); every 10 minutes the
  inventory (`nix eval .#nixfiles.inspect.hosts`). It only reads: only a chat's agent changes something.
- **Updates**: every 5 minutes, what each server runs (`readlink`, over `clan ssh`) against what nixfiles' main branch gives it,
  and the packages that differ (`updates.ts`). The branch is kept in `~/.cache/pi-roam-homelab`; your checkout isn't touched.
  **Deploy** starts a chat that does it, and `clan machines update` waits for your yes there.
- **Alerts**: a Grafana alert that fires, or a Gatus check whose two latest results failed. Resolved ones are kept for
  30 days (at most 300). One silenced in Grafana can wait: it shows until when, and isn't counted. A source that can't be read resolves nothing.
- **Chats**: one per investigation, sessions in the private project "Homelab" (made when the app first opens, working in
  nixfiles). `@nixbox` gives the agent that machine's facts and alerts; `homelab_status` reads everything.
- **These wait for a yes**: `clan machines update`, `clan vars generate`, a reboot and a shutdown (`guard.ts`, `worker.ts`). Everything else the
  agent runs, runs at once.
- **Look**: after [Agave](https://git.geninf.io/agave/agave): the agent beside a map or list of the machines, the line between
  them draggable. A machine's page lies over what it was opened from.
- **Map**: a press selects a machine, a second one opens it, a right click has its actions, a drag moves it (kept on that
  device).
- **Agent at work** shows on the machines a working chat's name says.
- **Switch**: Coding / Homelab, at one spot on every page: the top left corner. In Coding it heads the sidebar, as the session
  tabs need the title bar. Its red count lists the alerts that need you (`app-switch.tsx`).
- **Colours**: `grey-teal` or `pi-jade`, the two themes of nixfiles' `desktop/theme.nix`: `THEME` in `config.ts`.
- **Settings**: addresses, intervals and which host a Gatus check belongs to are in `config.ts`, as is what each host is drawn as.

- **Devices**: the remote consoles and the printer, with a link to each one's page (`DEVICES` in `config.ts`). Pi only checks
  those it can reach from the servers' network.
- **On a phone** the machines are a list, or a tall map with pinch to zoom; the pick is kept there.

## Credits

The machines are drawn as what they are: a JMCD 9S2 with its management card, a Minisforum MS-A2, a Home Assistant Green, a
Framework Laptop 13, a GL.iNet Flint 2, a Zyxel NWA50AX Pro, two JetKVMs and a printer. Those models are ours, made for this
plugin with Agave's renderer (`devices/` in Agave, MIT). To render them again, put `devices/models.mjs.txt` in place of
Agave's `devices/models.mjs` and `devices/tokens.json` in place of its `frontend/src/lib/computer-pictures/tokens.json`.

The desktop, the hosted server and the plate are Agave's own models (MIT), rendered here in this plugin's greys; the unknown
machine's icon is Agave's too. Its licence is in `devices/LICENSE`.
