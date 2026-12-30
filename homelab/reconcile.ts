// What a read of the alerts changes in the stored ones: a pure function, so a failed source can be shown to change
// nothing.
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { KEEP_RESOLVED_MS } from "./config.ts";
import type { Alert } from "./contract.ts";
import type { Firing } from "./sources.ts";

/** How many resolved alerts are kept, whatever their age: the page reads them whole. */
export const KEEP_RESOLVED = 300;

/** What each source says is firing; `undefined`: it couldn't be read. */
export type Reads = Readonly<Record<Alert["source"], readonly Firing[] | undefined>>;

export type Changes = { readonly put: readonly Alert[]; readonly remove: readonly string[] };

const ACTIVE = 0 as EpochMs;

/** The rows to write and to remove so that `stored` says what `reads` say at `now`. */
export function reconcile(stored: readonly Alert[], reads: Reads, now: EpochMs): Changes {
	const known = new Map(stored.map((alert) => [alert.id, alert]));
	const put: Alert[] = [];
	const firing = new Set<string>();
	for (const read of [reads.grafana, reads.gatus]) {
		for (const alert of read ?? []) {
			firing.add(alert.id);
			const before = known.get(alert.id);
			// The same start is the same firing, missed for a moment (Grafana restarting): reopened, not counted.
			const again = before !== undefined && before.resolvedAt !== ACTIVE && before.startedAt !== alert.startedAt;
			const next: Alert = {
				...alert,
				// While it stays active its start stays, though a source may only know its latest results.
				startedAt: before?.resolvedAt === ACTIVE ? before.startedAt : alert.startedAt,
				resolvedAt: ACTIVE,
				times: (before?.times ?? 1) + (again ? 1 : 0),
			};
			if (before === undefined || JSON.stringify(ordered(before)) !== JSON.stringify(ordered(next))) put.push(next);
		}
	}
	const resolved: Alert[] = [];
	for (const alert of stored) {
		if (firing.has(alert.id)) continue;
		if (alert.resolvedAt !== ACTIVE) resolved.push(alert);
		// Only a source that answered resolves its alerts.
		else if (reads[alert.source] !== undefined) {
			const done = { ...alert, resolvedAt: now };
			put.push(done);
			resolved.push(done);
		}
	}
	const kept = new Set(
		resolved
			.filter((alert) => now - alert.resolvedAt < KEEP_RESOLVED_MS)
			.sort((a, b) => b.resolvedAt - a.resolvedAt)
			.slice(0, KEEP_RESOLVED)
			.map((alert) => alert.id),
	);
	const remove = resolved.filter((alert) => !kept.has(alert.id)).map((alert) => alert.id);
	return { put: put.filter((alert) => !remove.includes(alert.id)), remove };
}

/** `alert`'s fields in one order, to compare two by their text. */
function ordered({ id, source, name, machine, summary, description, labels, startedAt, resolvedAt, times }: Alert) {
	return [id, source, name, machine, summary, description, labels, startedAt, resolvedAt, times];
}
