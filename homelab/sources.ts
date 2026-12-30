// Reading the sources: the inventory (a `nix eval` of nixfiles), metrics and alerts (Grafana) and checks (Gatus). Every
// read is a GET or an evaluation; nothing here reaches a machine. What a source answers is checked here (a trust
// boundary) and turned into the contract's shapes by pure functions.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { promisify } from "node:util";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { NIXFILES } from "./config.server.ts";
import { GATUS, GRAFANA, hostOfCheck, hostOfLabel, METRICS_DATASOURCE } from "./config.ts";
import type { Alert, Check, Machine } from "./contract.ts";
import { SILENCED } from "./status.ts";

const run = promisify(execFile);
const READ_TIMEOUT_MS = 15_000;
const EVAL_TIMEOUT_MS = 120_000;

/** A host as `nixfiles.inspect.hosts` gives it (the fields read). */
export type Host = Pick<Machine, "name" | "class" | "profile" | "address" | "clan" | "features">;

/** A firing alert, before the store knows since when and how often. */
export type Firing = Omit<Alert, "resolvedAt" | "times">;

/** Metrics by nixfiles host. */
export type Metrics = ReadonlyMap<string, Partial<Omit<Machine, keyof Host>>>;

/** A PromQL sample: its labels and value. */
export type Sample = { readonly metric: Readonly<Record<string, string>>; readonly value: number };

type Json = Readonly<Record<string, unknown>>;

const isObject = (value: unknown): value is Json =>
	typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const textOrNull = (value: unknown): string | null => (typeof value === "string" ? value : null);

function objects(value: unknown, what: string): readonly Json[] {
	if (!Array.isArray(value)) throw new Error(`${what}: unexpected answer`);
	return value.filter(isObject);
}

/** The time `value` says, or `fallback`. */
function timeOf(value: unknown, fallback: number): EpochMs {
	const at = Date.parse(text(value));
	// The time is made here, from a source's ISO text.
	return (Number.isNaN(at) ? fallback : at) as EpochMs;
}

async function getJson(url: string, signal: AbortSignal): Promise<unknown> {
	const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(READ_TIMEOUT_MS)]) });
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	return response.json();
}

/** Every host of nixfiles, evaluated from the checkout (its lock file never written). */
export async function readInventory(signal: AbortSignal): Promise<readonly Host[]> {
	const { stdout } = await run("nix", ["eval", "--json", "--no-write-lock-file", ".#nixfiles.inspect.hosts"], {
		cwd: NIXFILES,
		signal,
		timeout: EVAL_TIMEOUT_MS,
		maxBuffer: 16 * 1024 * 1024,
	});
	return hostsOf(JSON.parse(stdout));
}

export function hostsOf(answer: unknown): readonly Host[] {
	if (!isObject(answer)) throw new Error("inventory: unexpected answer");
	return Object.entries(answer)
		.flatMap(([name, host]) =>
			isObject(host)
				? [
						{
							name,
							class: text(host.class),
							profile: textOrNull(host.profile),
							address: textOrNull(host.lan) ?? textOrNull(host.srv) ?? textOrNull(host.wan),
							clan: host.clan === true,
							features: Array.isArray(host.features)
								? host.features.filter((feature) => typeof feature === "string")
								: [],
						},
					]
				: [],
		)
		.sort((a, b) => a.name.localeCompare(b.name));
}

/** The PromQL behind each metric; every sample carries the label `machine`. */
const QUERIES = {
	up: 'min by (machine) (up{type="telegraf"})',
	uptime: "max by (machine) (system_uptime)",
	memory: "max by (machine) (100 - mem_available_percent)",
	disk: 'max by (machine) (disk_used_percent{mode="rw"})',
	load: "max by (machine) (system_load1)",
	cpus: "max by (machine) (system_n_cpus)",
	failed: 'systemd_units_active_code{active="failed"}',
} as const;

export type Samples = Readonly<Record<keyof typeof QUERIES, readonly Sample[]>>;

export async function readMetrics(signal: AbortSignal): Promise<Metrics> {
	const query = async (promql: string) =>
		samplesOf(
			await getJson(
				`${GRAFANA}/api/datasources/proxy/uid/${METRICS_DATASOURCE}/api/v1/query?query=${encodeURIComponent(promql)}`,
				signal,
			),
		);
	const [up, uptime, memory, disk, load, cpus, failed] = await Promise.all([
		query(QUERIES.up),
		query(QUERIES.uptime),
		query(QUERIES.memory),
		query(QUERIES.disk),
		query(QUERIES.load),
		query(QUERIES.cpus),
		query(QUERIES.failed),
	]);
	return metricsOf({ up, uptime, memory, disk, load, cpus, failed });
}

export function samplesOf(answer: unknown): readonly Sample[] {
	if (!isObject(answer) || answer.status !== "success" || !isObject(answer.data)) {
		throw new Error("metrics: unexpected answer");
	}
	return objects(answer.data.result, "metrics").flatMap(({ metric, value }) => {
		const number = Array.isArray(value) ? Number(value[1]) : Number.NaN;
		// The labels of a PromQL answer are strings.
		return isObject(metric) && Number.isFinite(number)
			? [{ metric: metric as Record<string, string>, value: number }]
			: [];
	});
}

export function metricsOf(samples: Samples): Metrics {
	const metrics = new Map<string, Partial<Omit<Machine, keyof Host>>>();
	const add = (from: readonly Sample[], fields: (value: number) => Partial<Omit<Machine, keyof Host>>) => {
		for (const { metric, value } of from) {
			const host = hostOfLabel(metric.machine ?? "");
			metrics.set(host, { ...metrics.get(host), ...fields(value) });
		}
	};
	add(samples.up, (value) => ({ health: value > 0 ? "up" : "down" }));
	add(samples.uptime, (uptimeSeconds) => ({ uptimeSeconds }));
	add(samples.memory, (memoryUsedPercent) => ({ memoryUsedPercent }));
	add(samples.disk, (diskUsedPercent) => ({ diskUsedPercent }));
	add(samples.load, (load) => ({ load }));
	add(samples.cpus, (cpus) => ({ cpus }));
	for (const { metric } of samples.failed) {
		const host = hostOfLabel(metric.machine ?? "");
		const known = metrics.get(host);
		metrics.set(host, {
			...known,
			failedUnits: [...new Set([...(known?.failedUnits ?? []), metric.name ?? ""])].sort(),
		});
	}
	return metrics;
}

/** The machines: `hosts` with `metrics` (`undefined`: never read). */
export function machinesOf(hosts: readonly Host[], metrics: Metrics | undefined): readonly Machine[] {
	return hosts.map((host) => ({
		...host,
		features: [...host.features],
		health: metrics === undefined ? "unknown" : "unmonitored",
		uptimeSeconds: null,
		memoryUsedPercent: null,
		diskUsedPercent: null,
		load: null,
		cpus: null,
		failedUnits: [],
		...metrics?.get(host.name),
	}));
}

export async function readAlerts(signal: AbortSignal): Promise<readonly Firing[]> {
	const manager = `${GRAFANA}/api/alertmanager/grafana/api/v2`;
	const [alerts, silenced, silences] = await Promise.all([
		getJson(`${GRAFANA}/api/prometheus/grafana/api/v1/alerts`, signal),
		getJson(`${manager}/alerts?active=false&inhibited=false&silenced=true`, signal),
		getJson(`${manager}/silences`, signal),
	]);
	return withSilences(firingOf(alerts, Date.now()), silenced, silences);
}

/** An alert's labels, by name, without Grafana's own bookkeeping. */
const labelsOf = (value: unknown) =>
	Object.entries(isObject(value) ? value : {})
		.filter(([name]) => !name.startsWith("__"))
		.map(([name, value]) => ({ name, value: text(value) }))
		.sort((a, b) => a.name.localeCompare(b.name));

const idOf = (labels: ReturnType<typeof labelsOf>): string =>
	`grafana-${createHash("sha256").update(JSON.stringify(labels)).digest("hex").slice(0, 32)}`;

/** `firing`, those silenced in Grafana labelled with when that ends: its rules' states don't say. */
export function withSilences(firing: readonly Firing[], silenced: unknown, silences: unknown): readonly Firing[] {
	const ends = new Map(objects(silences, "silences").map(({ id, endsAt }) => [text(id), text(endsAt)]));
	const until = new Map(
		objects(silenced, "silenced alerts").flatMap(({ labels, status }) => {
			const by = isObject(status) && Array.isArray(status.silencedBy) ? status.silencedBy.map(text) : [];
			if (by.length === 0) return [];
			// ISO times in UTC: the latest sorts last.
			const end =
				by
					.map((id) => ends.get(id) ?? "")
					.sort()
					.at(-1) ?? "";
			return [[idOf(labelsOf(labels)), `${end.slice(0, 16).replace("T", " ")} UTC`] as const];
		}),
	);
	return firing.map((alert) => {
		const value = until.get(alert.id);
		return value === undefined ? alert : { ...alert, labels: [...alert.labels, { name: SILENCED, value }] };
	});
}

/** Grafana's alerts firing now: "Normal (NoData)" and "Pending" aren't. */
export function firingOf(answer: unknown, now: number): readonly Firing[] {
	if (!isObject(answer) || answer.status !== "success" || !isObject(answer.data)) {
		throw new Error("alerts: unexpected answer");
	}
	return objects(answer.data.alerts, "alerts").flatMap((alert) => {
		if (!/^(Alerting|Recovering|Error)/.test(text(alert.state))) return [];
		const annotations = isObject(alert.annotations) ? alert.annotations : {};
		const labels = labelsOf(alert.labels);
		const label = (name: string) => labels.find((each) => each.name === name)?.value ?? "";
		return [
			{
				id: idOf(labels),
				source: "grafana" as const,
				name: label("alertname"),
				machine: hostOfLabel(label("machine") || label("host") || label("_HOSTNAME")),
				summary: text(annotations.summary),
				description: text(annotations.description),
				labels: labels.filter(({ name }) => name !== "alertname" && name !== "grafana_folder"),
				startedAt: timeOf(alert.activeAt, now),
			},
		];
	});
}

/** Gatus' checks, and those failing long enough to be an alert. */
export type GatusRead = { readonly checks: readonly Check[]; readonly firing: readonly Firing[] };

export async function readGatus(signal: AbortSignal): Promise<GatusRead> {
	return gatusOf(await getJson(`${GATUS}/api/v1/endpoints/statuses?page=1&pageSize=3`, signal), Date.now());
}

/** A check is an alert once its two latest results failed: one failure alone is often a blip. */
export function gatusOf(answer: unknown, now: number): GatusRead {
	const checks: Check[] = [];
	const firing: Firing[] = [];
	for (const endpoint of objects(answer, "gatus")) {
		const results = objects(endpoint.results ?? [], "gatus")
			.map((result) => ({ result, at: timeOf(result.timestamp, now) }))
			.sort((a, b) => b.at - a.at);
		const [latest, previous] = results;
		if (latest === undefined) continue;
		const key = text(endpoint.key);
		const name = text(endpoint.name);
		const host = hostOfCheck(key);
		const ok = latest.result.success === true;
		checks.push({ key, name, host, ok, at: latest.at });
		if (ok || previous === undefined || previous.result.success === true) continue;
		const failed = objects(latest.result.conditionResults ?? [], "gatus")
			.filter((condition) => condition.success !== true)
			.map((condition) => text(condition.condition));
		const errors = Array.isArray(latest.result.errors) ? latest.result.errors.map(text) : [];
		firing.push({
			id: `gatus-${key}`,
			source: "gatus",
			name: `${name} check failing`,
			machine: host,
			summary: failed.join(", "),
			description: errors.join("\n"),
			labels: [{ name: "hostname", value: text(latest.result.hostname) }],
			startedAt: previous.at,
		});
	}
	return { checks: checks.sort((a, b) => a.name.localeCompare(b.name)), firing };
}
