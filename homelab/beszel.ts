// What Beszel measures, from the file nixfiles' homepage publishes for its machines tab every 30 seconds
// (`homepage-beszel-export`): no sign-in, and only a GET. It fills in the machines Grafana doesn't know, and gives every
// one its hardware: processor, temperatures, graphics cards, pools and drives.
import { BESZEL, BESZEL_STALE_MS, hostOfBeszel } from "./config.ts";
import type { Hardware } from "./contract.ts";
import type { Metrics } from "./sources.ts";

const READ_TIMEOUT_MS = 15_000;

export type BeszelRead = { readonly hardware: readonly Hardware[]; readonly metrics: Metrics };

export async function readBeszel(signal: AbortSignal): Promise<BeszelRead> {
	const response = await fetch(BESZEL, { signal: AbortSignal.any([signal, AbortSignal.timeout(READ_TIMEOUT_MS)]) });
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	// The file outlives what writes it: an old one says nothing about now.
	const written = Date.parse(response.headers.get("last-modified") ?? "");
	const age = Date.now() - written;
	if (Number.isNaN(age)) throw new Error("missing or invalid Last-Modified header");
	if (age > BESZEL_STALE_MS) throw new Error(`not updated for ${Math.round(age / 60_000)} minutes`);
	return beszelOf(await response.json());
}

type Json = Readonly<Record<string, unknown>>;
const isObject = (value: unknown): value is Json =>
	typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const number = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const objects = (value: unknown): readonly Json[] => (Array.isArray(value) ? value.filter(isObject) : []);

/** The file's machines by nixfiles host; it throws for an answer it can't read. */
export function beszelOf(answer: unknown): BeszelRead {
	if (!isObject(answer) || !Array.isArray(answer.machines)) throw new Error("unexpected answer");
	const metrics = new Map<string, Metrics extends ReadonlyMap<string, infer M> ? M : never>();
	const hardware = objects(answer.machines).map((machine): Hardware => {
		const system = text(machine.name);
		const name = hostOfBeszel(system);
		const load = Array.isArray(machine.load) ? number(machine.load[0]) : null;
		const status = text(machine.status);
		metrics.set(name, {
			health: status === "up" ? "up" : status === "down" ? "down" : "unmonitored",
			// What it measured last says nothing about a machine that is gone.
			...(status === "up"
				? {
						uptimeSeconds: number(machine.uptime),
						memoryUsedPercent: number(machine.mem),
						diskUsedPercent: number(machine.disk),
						load,
						cpus: number(machine.cores),
					}
				: {}),
		});
		const own = (rows: unknown) => objects(rows).filter((row) => text(row.system) === system);
		return {
			name,
			cpuPercent: status === "up" ? number(machine.cpu) : null,
			cpuModel: text(machine.cpuModel),
			cores: number(machine.cores),
			memoryBytes: number(machine.memTotal),
			os: text(machine.os),
			kernel: text(machine.kernel),
			temperatures: Object.entries(isObject(machine.temps) ? machine.temps : {})
				.flatMap(([sensor, value]) => {
					const celsius = number(value);
					return celsius === null ? [] : [{ name: sensor, celsius }];
				})
				.sort((a, b) => b.celsius - a.celsius),
			gpus: objects(machine.gpus).map((gpu) => ({
				name: text(gpu.name),
				usagePercent: number(gpu.usage) ?? 0,
				// Beszel gives a card's memory in MiB.
				memoryUsedBytes: (number(gpu.memUsed) ?? 0) * MIB,
				memoryBytes: (number(gpu.memTotal) ?? 0) * MIB,
				watts: number(gpu.power) ?? 0,
			})),
			pools: own(answer.pools)
				.map((pool) => ({
					name: text(pool.name),
					kind: text(pool.kind),
					health: text(pool.health),
					bytes: number(pool.size) ?? 0,
					usedBytes: number(pool.alloc) ?? 0,
				}))
				.sort((a, b) => a.name.localeCompare(b.name)),
			drives: own(answer.drives)
				.map((drive) => ({
					name: text(drive.name).replace(/^\/dev\//, ""),
					model: text(drive.model),
					state: text(drive.state),
					bytes: number(drive.capacity) ?? 0,
					celsius: number(drive.temp),
					hours: number(drive.hours),
				}))
				.sort((a, b) => a.name.localeCompare(b.name)),
		};
	});
	return { hardware: hardware.sort((a, b) => a.name.localeCompare(b.name)), metrics };
}

const MIB = 1024 * 1024;

/**
 * `metrics` with Beszel's memory: Grafana's counts ZFS's cache as used, which a machine gives back when it needs it. Only
 * from a read that just worked: an old value would hide what Grafana says now.
 */
export function withBeszelMemory(metrics: Metrics | undefined, beszel: Metrics | undefined): Metrics | undefined {
	if (metrics === undefined || beszel === undefined) return metrics;
	return new Map(
		[...metrics].map(([host, known]) => {
			if (known.health === "down") return [host, known];
			const memoryUsedPercent = beszel.get(host)?.memoryUsedPercent;
			return [host, memoryUsedPercent == null ? known : { ...known, memoryUsedPercent }];
		}),
	);
}

/** `first`'s metrics, and `second`'s where it has none; `undefined` while neither was read. */
export function filledIn(first: Metrics | undefined, second: Metrics | undefined): Metrics | undefined {
	if (first === undefined || second === undefined) return first ?? second;
	const both = new Map(first);
	for (const [host, more] of second) {
		const existing = first.get(host);
		if (existing?.health === "down") continue;
		both.set(host, { ...more, ...existing });
	}
	return both;
}
