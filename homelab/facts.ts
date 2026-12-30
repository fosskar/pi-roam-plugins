// What an agent reads of the homelab, as data: a machine's facts, and the alerts. Pure.
import type { Alert, Beszel, Check, Fleet, Machine, Updates } from "./contract.ts";

const alertFacts = ({ source, name, machine, summary, description, labels, startedAt, resolvedAt, times }: Alert) => ({
	source,
	name,
	machine: machine === "" ? null : machine,
	summary,
	description,
	labels: Object.fromEntries(labels.map((label) => [label.name, label.value])),
	startedAt: new Date(startedAt).toISOString(),
	...(resolvedAt === 0 ? { active: true } : { active: false, resolvedAt: new Date(resolvedAt).toISOString() }),
	timesFired: times,
});

const checkFacts = ({ name, ok, at }: Check) => ({ name, ok, at: new Date(at).toISOString() });

/** Resolved alerts named for one machine: the newest. */
const RESOLVED = 5;

/** One machine: its facts, its checks, its active alerts and its latest resolved ones; `undefined`: not in nixfiles. */
export function machineFacts(name: string, fleet: Fleet, alerts: readonly Alert[], beszel: Beszel, updates: Updates) {
	const machine = fleet.machines.find((each) => each.name === name);
	if (machine === undefined) return undefined;
	const own = alerts.filter((alert) => alert.machine === name);
	const resolved = own.filter((alert) => alert.resolvedAt !== 0).toSorted((a, b) => b.resolvedAt - a.resolvedAt);
	return {
		...machine,
		update: updates.machines.find((each) => each.name === name) ?? null,
		hardware: beszel.hosts.find((each) => each.name === name) ?? null,
		checks: fleet.checks.filter((check) => check.host === name).map(checkFacts),
		alerts: [...own.filter((alert) => alert.resolvedAt === 0), ...resolved.slice(0, RESOLVED)].map(alertFacts),
	};
}

const short = ({ features: _features, ...facts }: Machine) => facts;

/** Every machine without its features, the failing checks, the active alerts, and what couldn't be read. */
export function fleetFacts(fleet: Fleet, alerts: readonly Alert[], beszel: Beszel, updates: Updates) {
	return {
		machines: fleet.machines.map(short),
		mainBranch: { revision: updates.revision, subject: updates.subject },
		updates: updates.machines.map(({ name, state, changes }) => ({ name, state, changedPackages: changes.length })),
		failingChecks: fleet.checks
			.filter((check) => !check.ok)
			.map((check) => ({ ...checkFacts(check), host: check.host })),
		activeAlerts: alerts.filter((alert) => alert.resolvedAt === 0).map(alertFacts),
		unreadable: Object.entries({ ...fleet.sources, beszel: beszel.source, updates: updates.source }).flatMap(
			([source, { error }]) => (error === null ? [] : [{ source, error }]),
		),
	};
}
