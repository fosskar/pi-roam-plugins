// How a machine and an alert read to a person: pure functions the map, the list and a machine's page share.
import { canWait, partOf } from "./config.ts";
import type { Alert, Machine } from "./contract.ts";

/** `needs`: look at it; `waits`: it can wait; `fine`; `off`: nothing measures it, so nothing is claimed. */
export type Signal = "needs" | "waits" | "fine" | "off";

export type Status = {
	readonly signal: Signal;
	/** What is wrong, worst first: an alert's name, or that the machine or a unit is down. */
	readonly problems: readonly string[];
};

/** An alert's name as a person reads it: Grafana's rules all start with "Machines". */
export function shortName(alert: Pick<Alert, "name">): string {
	const name = alert.name.replace(/^Machines /, "").replace(/ after update$/, "");
	return name.charAt(0).toUpperCase() + name.slice(1);
}

export const isActive = (alert: Alert): boolean => alert.resolvedAt === 0;

/** The label of an alert silenced in Grafana: its value says until when. */
export const SILENCED = "silenced until";

const mayWait = (alert: Alert): boolean => canWait(alert.name) || alert.labels.some(({ name }) => name === SILENCED);

/** Active alerts that need someone now. */
export const needing = (alerts: readonly Alert[]): readonly Alert[] =>
	alerts.filter((alert) => isActive(alert) && !mayWait(alert));

/** Active alerts that can wait: by their name, or silenced. */
export const waiting = (alerts: readonly Alert[]): readonly Alert[] =>
	alerts.filter((alert) => isActive(alert) && mayWait(alert));

/** How `machine` stands, given every alert. */
export function statusOf(machine: Machine, alerts: readonly Alert[], offline: string): Status {
	// A printer that is off is no problem: a device only says whether it answers.
	if (machine.class === "device") return { signal: machine.health === "up" ? "fine" : "off", problems: [] };
	const own = alerts.filter((alert) => alert.machine === machine.name);
	const urgent = needing(own).map(shortName);
	const later = waiting(own).map(shortName);
	const down = machine.health === "down" ? [offline] : [];
	const problems = [...new Set([...down, ...urgent, ...later])];
	if (down.length + urgent.length > 0) return { signal: "needs", problems };
	if (later.length > 0) return { signal: "waits", problems };
	return { signal: machine.health === "up" ? "fine" : "off", problems };
}

export type Group = "servers" | "workstations" | "network" | "devices";

const ownGroup = (machine: Machine): Group =>
	machine.class === "openwrt"
		? "network"
		: machine.class === "device"
			? "devices"
			: machine.profile === "server"
				? "servers"
				: "workstations";

const GROUPS: readonly Group[] = ["servers", "workstations", "network", "devices"];

/** The machines by group, in the order they are shown; a group with none is left out. */
export function grouped(machines: readonly Machine[]): readonly { group: Group; machines: readonly Machine[] }[] {
	const parts = (name: string) => machines.filter((each) => partOf(each.name) === name);
	const alone = machines.filter(({ name }) => {
		const whole = partOf(name);
		return whole === undefined || !machines.some((each) => each.name === whole);
	});
	return GROUPS.map((group) => ({
		group,
		// A server's own parts come right after it.
		machines: alone
			.filter((each) => ownGroup(each) === group)
			.flatMap((machine) => [machine, ...parts(machine.name)]),
	})).filter((each) => each.machines.length > 0);
}

/** Whether a pool's or a drive's health says it is failing; one that says nothing isn't claimed to be. */
export const isFailing = (health: string): boolean =>
	/fail|degraded|faulted|offline|unavail|removed|suspended|warn/i.test(health);
