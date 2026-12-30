// The monitor: one per Pi, held for the plugin's life. It reads the sources on a timer, keeps the latest fleet in memory
// and the alerts in its table. It only reads: it has no way to change a machine.
import {
	arr,
	type Context,
	contribute,
	type EpochMs,
	type FacetHost,
	int,
	json,
	method,
	type PiRoamPrincipal,
	query,
	reportError,
	str,
} from "@earendil-works/pi-roam/v1";
import { type BeszelRead, filledIn, readBeszel, withBeszelMemory } from "./beszel.ts";
import { INVENTORY_MS, POLL_MS, UPDATES_MS } from "./config.ts";
import { Alert, Beszel, Fleet, Label, type MachineUpdate, type Source, Updates } from "./contract.ts";
import { readDevices } from "./device-links.ts";
import { homelabPlugin } from "./plugin.ts";
import { KEEP_RESOLVED, reconcile } from "./reconcile.ts";
import { type Host, type Metrics, machinesOf, readAlerts, readGatus, readInventory, readMetrics } from "./sources.ts";
import { lookAt, UPDATE_READERS, type UpdateReaders } from "./updates.ts";

/** One row per alert (see `Alert`). */
const Alerts = homelabPlugin.table("alerts", {
	version: 1,
	columns: {
		id: str(),
		source: str<Alert["source"]>(),
		name: str(),
		machine: str(),
		summary: str(),
		description: str(),
		labels: json(arr(Label), { version: 1 }),
		startedAt: int<EpochMs>(),
		resolvedAt: int<EpochMs>(),
		times: int(),
	},
	key: ["id"],
});

/** The most alerts read: the resolved ones kept (`reconcile`) and more active ones than this homelab can have. */
const ALERTS_MAX = KEEP_RESOLVED + 700;

export const Monitor = homelabPlugin.local("monitor", {
	version: 1,
	params: {},
	members: { fleet: Fleet, alerts: arr(Alert), beszel: Beszel, updates: Updates, refresh: method() },
});

const NEVER: Source = { readAt: 0 as EpochMs, error: null };

const EMPTY: Fleet = {
	machines: [],
	checks: [],
	sources: { inventory: NEVER, metrics: NEVER, alerts: NEVER, gatus: NEVER },
};

/** The sources' readers: a test gives its own. */
export type Readers = {
	readonly inventory: typeof readInventory;
	readonly metrics: typeof readMetrics;
	readonly alerts: typeof readAlerts;
	readonly gatus: typeof readGatus;
	readonly beszel: typeof readBeszel;
	readonly devices: typeof readDevices;
};

const READERS: Readers = {
	inventory: readInventory,
	metrics: readMetrics,
	alerts: readAlerts,
	gatus: readGatus,
	beszel: readBeszel,
	devices: readDevices,
};

/** Serves `Monitor` on `host`, and holds it for the plugin's life. */
export function serveMonitor(
	host: FacetHost<PiRoamPrincipal>,
	readers: Readers = READERS,
	updateReaders: UpdateReaders = UPDATE_READERS,
): void {
	host.serve(Monitor, (_params, self) => {
		const table = self.table(Alerts);
		const alerts = self.query(table, query(Alerts), ALERTS_MAX);
		const fleet = self.writable<Fleet>(EMPTY);
		const beszel = self.writable<Beszel>({ source: NEVER, hosts: [] });
		const updates = self.writable<Updates>({
			source: NEVER,
			revision: "",
			subject: "",
			committedAt: 0 as EpochMs,
			machines: [],
		});
		const ending = new AbortController();
		let hosts: readonly Host[] = [];
		let metrics: Metrics | undefined;
		let measuredByBeszel: BeszelRead["metrics"] | undefined;
		let knownMetrics: Metrics | undefined;

		/** Reads one source: its answer (`undefined`: it failed) and how it stands now. */
		const read = async <T>(before: () => Source, reader: (signal: AbortSignal) => Promise<T>) => {
			try {
				const value = await reader(ending.signal);
				return { value, state: { readAt: Date.now() as EpochMs, error: null } };
			} catch (error) {
				return { value: undefined, state: { readAt: before().readAt, error: reasonOf(error) } };
			}
		};

		const of = (source: keyof Fleet["sources"]) => () => fleet.value.sources[source];

		// Slow `nix eval`: kept off the HTTP poll so live metrics, alerts and Refresh never wait for it.
		let readingInventory: Promise<boolean> | undefined;
		const refreshInventory = async (): Promise<boolean> => {
			const inventory = await read(of("inventory"), readers.inventory);
			if (ending.signal.aborted) return false;
			if (inventory.value !== undefined) hosts = inventory.value;
			if (knownMetrics === undefined) await running?.catch(() => {});
			if (ending.signal.aborted) return false;
			fleet.set({
				...fleet.value,
				machines: [...machinesOf(hosts, knownMetrics)],
				sources: { ...fleet.value.sources, inventory: inventory.state },
			});
			return inventory.value !== undefined;
		};
		const refreshInventoryOnce = () => {
			readingInventory ??= refreshInventory().finally(() => {
				readingInventory = undefined;
			});
			return readingInventory;
		};

		const poll = async (context: Context) => {
			const [measured, firing, gatus, hardware, devices] = await Promise.all([
				read(of("metrics"), readers.metrics),
				read(of("alerts"), readers.alerts),
				read(of("gatus"), readers.gatus),
				read(() => beszel.value.source, readers.beszel),
				readers.devices(ending.signal),
			]);
			if (ending.signal.aborted) return;
			metrics = measured.value ?? metrics;
			measuredByBeszel = hardware.value?.metrics ?? measuredByBeszel;
			beszel.set({ source: hardware.state, hosts: [...(hardware.value?.hardware ?? beszel.value.hosts)] });
			const both = filledIn(metrics, measuredByBeszel);
			knownMetrics = filledIn(withBeszelMemory(both, hardware.value?.metrics), devices);
			fleet.set({
				machines: [...machinesOf(hosts, knownMetrics)],
				checks: gatus.value === undefined ? fleet.value.checks : [...gatus.value.checks],
				sources: {
					inventory: fleet.value.sources.inventory,
					metrics: measured.state,
					alerts: firing.state,
					gatus: gatus.state,
				},
			});
			const reads = { grafana: firing.value, gatus: gatus.value?.firing };
			await self.tx(async (tx) => {
				const { put, remove } = reconcile(alerts.value, reads, Date.now() as EpochMs);
				for (const alert of put) tx.put(table, alert);
				for (const id of remove) tx.delete(table, { id });
			}, context);
		};

		// The systems main gives, by revision and machine: an evaluation each, kept until main moves.
		const targets = new Map<string, string>();
		const compare = async () => {
			const main = await read(() => updates.value.source, updateReaders.main);
			if (ending.signal.aborted) return;
			if (main.value === undefined) return updates.set({ ...updates.value, source: main.state });
			const looked = hosts
				.filter((host) => host.clan)
				.map(({ name, features }) => ({
					name,
					known: [
						...features,
						...fleet.value.checks.filter((check) => check.host === name).map((check) => check.name),
					],
				}));
			const before = new Map(updates.value.machines.map((each) => [each.name, each]));
			const moved = main.value.revision !== updates.value.revision;
			const unknown = (name: string): MachineUpdate => ({
				name,
				state: "checking",
				since: before.get(name)?.since ?? (0 as EpochMs),
				changes: [],
			});
			updates.set({
				source: main.state,
				revision: main.value.revision,
				subject: main.value.subject,
				committedAt: main.value.at,
				machines: looked.map(({ name }) => (moved ? undefined : before.get(name)) ?? unknown(name)),
			});
			await lookAt(looked, main.value, targets, updateReaders, ending.signal, (update) => {
				const { machines } = updates.value;
				updates.set({
					...updates.value,
					machines: machines.map((each) => (each.name === update.name ? update : each)),
				});
			});
		};
		let comparing: Promise<void> | undefined;
		const compareOnce = (context: Context) => {
			comparing ??= compare()
				.catch((error: unknown) => {
					if (ending.signal.aborted) return;
					updates.set({ ...updates.value, source: { ...updates.value.source, error: reasonOf(error) } });
					reportError("homelab: comparing with main failed", error, context);
				})
				.finally(() => {
					comparing = undefined;
				});
			return comparing;
		};

		// One poll at a time.
		let running: Promise<void> | undefined;
		const pollOnce = (context: Context) => {
			running ??= poll(context).finally(() => {
				running = undefined;
			});
			return running;
		};

		self.open(
			async (context) => {
				let timer: ReturnType<typeof setTimeout> | undefined;
				const next = (delay: number) => {
					timer = setTimeout(async () => {
						await pollOnce(context).catch((error: unknown) => {
							if (!ending.signal.aborted) reportError("homelab: a poll failed", error, context);
						});
						if (!ending.signal.aborted) next(POLL_MS);
					}, delay);
				};
				next(0);
				let inventoryTimer: ReturnType<typeof setTimeout> | undefined;
				const nextInventory = (delay: number) => {
					inventoryTimer = setTimeout(async () => {
						const ok = await refreshInventoryOnce().catch((error: unknown) => {
							if (!ending.signal.aborted) reportError("homelab: reading inventory failed", error, context);
							return false;
						});
						// A failed evaluation is tried again sooner than a working one.
						if (!ending.signal.aborted) nextInventory(ok ? INVENTORY_MS : POLL_MS);
					}, delay);
				};
				nextInventory(0);
				// The machines come with the first inventory read.
				let later: ReturnType<typeof setTimeout> | undefined;
				const nextCompare = (delay: number) => {
					later = setTimeout(async () => {
						await readingInventory?.catch(() => {});
						await running?.catch(() => {});
						await compareOnce(context);
						if (!ending.signal.aborted) nextCompare(UPDATES_MS);
					}, delay);
				};
				nextCompare(1);
				return {
					stop: () => {
						clearTimeout(inventoryTimer);
						clearTimeout(timer);
						clearTimeout(later);
					},
				};
			},
			({ stop }) => {
				ending.abort();
				stop();
			},
		);

		return {
			fleet: self.derive([fleet], ([value]) => value),
			alerts,
			beszel: self.derive([beszel], ([value]) => value),
			updates: self.derive([updates], ([value]) => value),
			refresh: async (ctx) => {
				// A poll under way may have read before what the person wants to see: this one reads after it.
				await running?.catch(() => {});
				// Shown as it comes: an evaluation outlasts a press.
				void refreshInventoryOnce();
				await pollOnce(ctx);
				void compareOnce(ctx);
				return null;
			},
		};
	});
	contribute(host, homelabPlugin.id("monitor-holder"), (self) => {
		self.get(Monitor, {});
	});
}

/** Why a read failed, in a few words. */
function reasonOf(error: unknown): string {
	if (!(error instanceof Error)) return "unknown error";
	if (error.name === "TimeoutError") return "timed out";
	const cause = error.cause instanceof Error ? `: ${error.cause.message}` : "";
	return `${error.message.split("\n", 1)[0]}${cause}`.slice(0, 200);
}
