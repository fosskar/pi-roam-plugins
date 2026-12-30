// The gate asks before `clan machines update`, `clan vars generate`, a restart and a switch-off, however run, and before nothing else.
import assert from "node:assert/strict";
import { it } from "node:test";
import { parse, verdictOf } from "../guard.ts";

const RUN = [
	"ls -la > /tmp/x",
	"nix develop -c clan ssh nixbox -c 'systemctl restart immich'",
	"clan ssh nixbox -c 'last reboot | head -3'",
	"ssh nixbox 'journalctl -b -1 | grep reboot'",
	"cat /run/reboot-required; ls x > y",
	"ssh nixbox systemctl restart reboot-check.service",
	"rg reboot modules/",
	"rg 'poweroff|shutdown' modules/",
	"ssh nixbox 'journalctl -u systemd-poweroff.service | grep shutdown'",
	"ssh nixbox shutdown -c",
	"systemctl status halt.target",
	"ssh nixbox 'rm -r /var/cache/x; echo $(date)'",
	"git add -A && git commit -m 'clan machines update' && git push",
	"rg 'clan machines update' docs",
	"echo clan vars generate",
	"clan machines list",
	"clan machines update --help",
	"clan vars list nixbox",
	"clan vars get nixbox x/y",
	"nix flake update",
	"clan ssh nixbox -c bash -c 'readlink /run/current-system; systemctl --failed'",
	"sudo systemctl daemon-reload",
	"sudo -u ssh ssh host ls",
	"systemctl -H nixbox status halt.target",
	'journalctl | grep "reboot" > /tmp/out',
	"journalctl | grep 'poweroff' > /tmp/out",
	'echo "shutdown" > /tmp/out',
];

const ASK: readonly (readonly [string, string])[] = [
	["clan machines update nixbox", "Deploy nixbox"],
	["nix develop -c clan machines update nixbox 2>&1 | tail -20", "Deploy nixbox"],
	["cd ~/Projects/nixfiles && clan --debug machines update", "Deploy every machine"],
	["for h in a b; do clan machines update $h; done", "Deploy $h"],
	["bash -c 'clan machines update nixbox'", "Deploy nixbox"],
	["ssh desktop 'cd nixfiles; clan machines update gateway'", "Deploy gateway"],
	["echo nixbox | xargs clan machines update", "Deploy every machine"],
	["clan machines update nixbox > /tmp/log", "Run a Clan command"],
	["reboot", "Reboot"],
	["nix develop -c clan ssh nixbox -c reboot", "Reboot nixbox"],
	["clan ssh nixbox -c 'sudo systemctl reboot'", "Reboot nixbox"],
	["ssh -o ConnectTimeout=5 root@gateway 'sync; /run/current-system/sw/bin/reboot'", "Reboot gateway"],
	["ssh nixbox sudo shutdown -r now", "Reboot nixbox"],
	["poweroff", "Shut down"],
	["clan ssh nixbox -c 'sudo poweroff'", "Shut down nixbox"],
	["ssh root@gateway shutdown -h +5", "Shut down gateway"],
	["ssh nixbox shutdown", "Shut down nixbox"],
	["clan ssh nixbox -c 'systemctl poweroff'", "Shut down nixbox"],
	["ssh nixbox 'echo x > /tmp/y; poweroff'", "Shut down nixbox"],
	["poweroff > /tmp/x", "Shut down"],
	["ssh nixbox 'echo $(date) > /tmp/x; reboot'", "Reboot nixbox"],
	["bash -c 'sleep 5 && reboot'", "Reboot"],
	["bash -c reboot", "Reboot"],
	["nix develop -c clan ssh nixbox -c bash -c reboot", "Reboot nixbox"],
	["clan ssh nixbox -c bash -c 'sleep 1; poweroff'", "Shut down nixbox"],
	["sudo sh -ec poweroff", "Shut down"],
	["clan machines update nixbox gateway", "Deploy nixbox, gateway"],
	["clan vars generate", "Generate vars"],
	["nix develop --command clan vars generate nixbox --generator x", "Generate vars for nixbox"],
	["clan --flake . ssh nixbox -c reboot", "Reboot nixbox"],
	["nix run .#clan -- ssh nixbox -c reboot", "Reboot nixbox"],
	["sudo -u ssh ssh host reboot", "Reboot host"],
	["systemctl -H nixbox reboot", "Reboot"],
	["systemctl --host nixbox poweroff", "Shut down"],
	["systemctl -M container halt", "Shut down"],
	["systemctl --machine container soft-reboot", "Reboot"],
	["env -i reboot", "Reboot"],
	["env -u PATH poweroff", "Shut down"],
	["env -i -u HOME FOO=1 reboot", "Reboot"],
	["timeout -s KILL 5 reboot", "Reboot"],
	["timeout -k 5 10 poweroff", "Shut down"],
	["/run/wrappers/bin/sudo reboot", "Reboot"],
	["/usr/bin/ssh host reboot", "Reboot host"],
	["/usr/bin/env -i /run/wrappers/bin/sudo /usr/bin/timeout -s KILL 5 /sbin/reboot", "Reboot"],
	["echo hi > /tmp/x; clan ssh nixbox -- reboot", "Reboot"],
	["echo hi > /tmp/x; clan ssh nixbox -- poweroff", "Shut down"],
	["reboot&>/dev/null", "Reboot"],
	["poweroff&>/dev/null", "Shut down"],
];

for (const command of RUN) it(`runs: ${command}`, () => assert.deepEqual(verdictOf(command), { ask: false }));
for (const [command, what] of ASK)
	it(`asks: ${command}`, () => assert.deepEqual(verdictOf(command), { ask: true, what }));

it("parse flushes an in-progress word before &>", () => {
	assert.deepEqual(parse("reboot&>/dev/null"), [["reboot"]]);
});
