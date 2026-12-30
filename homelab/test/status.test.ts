// How machines and alerts read: what needs someone, what can wait, and nothing claimed of what isn't measured.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import type { Alert, Health, Machine } from "../contract.ts";
import { SILENCED, statusOf } from "../status.ts";

const machine = (health: Health) => ({ name: "nixbox", health }) as Machine;
const alert = (name: string, resolvedAt = 0, labels: Alert["labels"] = []) =>
	({ name, machine: "nixbox", resolvedAt: resolvedAt as EpochMs, labels }) as Alert;
const REBOOT = "Machines reboot required after update";

it("puts what needs someone before what can wait", () => {
	const status = statusOf(machine("up"), [alert(REBOOT), alert("Machines filesystem usage")], "Offline");
	assert.deepEqual(status, { signal: "needs", problems: ["Filesystem usage", "Reboot required"] });
	assert.equal(statusOf(machine("up"), [alert(REBOOT)], "Offline").signal, "waits");
	assert.deepEqual(statusOf(machine("down"), [], "Offline"), { signal: "needs", problems: ["Offline"] });
});

it("lets a silenced alert wait", () => {
	const silenced = alert("Disk", 0, [{ name: SILENCED, value: "2026-12-25 12:00 UTC" }]);
	assert.deepEqual(statusOf(machine("up"), [silenced], "Offline"), { signal: "waits", problems: ["Disk"] });
});

it("is fine only where it is measured, and forgets resolved alerts", () => {
	assert.equal(statusOf(machine("up"), [alert("Disk", 5)], "Offline").signal, "fine");
	assert.equal(statusOf(machine("unmonitored"), [], "Offline").signal, "off");
});
