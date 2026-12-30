// What the sources' answers become, and what a read changes in the stored alerts.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { KEEP_RESOLVED_MS } from "../config.ts";
import type { Alert } from "../contract.ts";
import { KEEP_RESOLVED, reconcile } from "../reconcile.ts";
import { type Firing, firingOf, gatusOf, hostsOf, machinesOf, metricsOf, samplesOf, withSilences } from "../sources.ts";

const at = (ms: number) => ms as EpochMs;
const NOW = at(Date.parse("2026-12-22T16:00:00Z"));

const firing = (id: string, startedAt = NOW): Firing => ({
	id,
	source: "grafana",
	name: "Disk full",
	machine: "nixbox",
	summary: "",
	description: "",
	labels: [],
	startedAt,
});
const stored = (id: string, resolvedAt = at(0), startedAt = NOW): Alert => ({
	...firing(id, startedAt),
	resolvedAt,
	times: 1,
});

describe("Grafana's alerts", () => {
	const answer = (...alerts: object[]) => ({ status: "success", data: { alerts } });

	it("keeps those firing, by nixfiles host, without Grafana's own labels", () => {
		const [alert, ...others] = firingOf(
			answer(
				{
					state: "Alerting",
					activeAt: "2026-12-20T09:39:00Z",
					labels: { alertname: "WAN down", host: "openwrt", __grafana_receiver__: "x", component: "wan" },
					annotations: { summary: "no link" },
				},
				{ state: "Normal", labels: { alertname: "a" } },
				{ state: "Normal (NoData)", labels: { alertname: "b" } },
				{ state: "Pending", labels: { alertname: "c" } },
			),
			NOW,
		);
		assert.deepEqual(others, []);
		assert.equal(alert?.name, "WAN down");
		assert.equal(alert?.machine, "router");
		assert.equal(alert?.startedAt, Date.parse("2026-12-20T09:39:00Z"));
		assert.deepEqual(
			alert?.labels.map(({ name }) => name),
			["component", "host"],
		);
	});

	it("says until when an alert is silenced, keeping its id and leaving others alone", () => {
		const labels = (device: string) => ({ alertname: "Disk full", device, host: "nixbox" });
		const read = firingOf(answer(...["a", "b"].map((d) => ({ state: "Alerting", labels: labels(d) }))), NOW);
		const [a, b] = withSilences(
			read,
			[{ labels: { ...labels("a"), __alert_rule_uid__: "x" }, status: { silencedBy: ["s"] } }],
			[{ id: "s", endsAt: "2026-12-25T12:00:00.000Z" }],
		);
		assert.equal(a?.id, read[0]?.id);
		assert.deepEqual(a?.labels.at(-1), { name: "silenced until", value: "2026-12-25 12:00 UTC" });
		assert.deepEqual(b, read[1]);
		assert.throws(() => withSilences(read, { error: "x" }, []));
	});

	it("refuses an answer it can't read, never taking it for no alerts", () => {
		assert.throws(() => firingOf({ status: "error" }, NOW));
		assert.throws(() => firingOf({ status: "success", data: {} }, NOW));
		assert.throws(() => gatusOf({ error: "x" }, NOW));
	});
});

describe("Gatus' checks", () => {
	const endpoint = (...successes: boolean[]) => ({
		key: "_immich-ml",
		name: "Immich ML",
		// Oldest first, as Gatus answers.
		results: successes.map((success, minute) => ({ success, timestamp: `2026-12-22T15:0${minute}:00Z` })),
	});

	it("is an alert only once the two latest results failed", () => {
		assert.equal(gatusOf([endpoint(false, false, true)], NOW).firing.length, 0);
		const blip = gatusOf([endpoint(true, true, false)], NOW);
		assert.deepEqual([blip.firing.length, blip.checks[0]?.ok], [0, false]);
		const [alert] = gatusOf([endpoint(true, false, false)], NOW).firing;
		assert.deepEqual([alert?.id, alert?.machine], ["gatus-_immich-ml", "nixworker"]);
	});
});

describe("the machines", () => {
	const hosts = hostsOf({
		router: { class: "openwrt", clan: false, lan: "192.168.10.1", features: [] },
		gateway: { class: "nixos", clan: true, lan: null, srv: null, wan: "138.201.155.21", features: ["btrfs"] },
		laptop: { class: "nixos", clan: true, lan: "192.168.10.150", features: [] },
	});
	const sample = (machine: string, value: number, more = {}) => ({ metric: { machine, ...more }, value });
	const none = { uptime: [], memory: [], disk: [], load: [], cpus: [], failed: [] };

	it("are up or down by their scrape, and not monitored without one", () => {
		const metrics = metricsOf({ ...none, up: [sample("openwrt", 1), sample("gateway", 0)] });
		const health = Object.fromEntries(machinesOf(hosts, metrics).map((each) => [each.name, each.health]));
		assert.deepEqual(health, { gateway: "down", laptop: "unmonitored", router: "up" });
		assert.equal(machinesOf(hosts, undefined)[0]?.health, "unknown");
	});

	it("carry an address, failed units and numbers", () => {
		const metrics = metricsOf({
			...none,
			up: [sample("gateway", 1)],
			failed: [sample("gateway", 3, { name: "b.service" }), sample("gateway", 3, { name: "a.service" })],
		});
		const gateway = machinesOf(hosts, metrics).find((each) => each.name === "gateway");
		assert.equal(gateway?.address, "138.201.155.21");
		assert.deepEqual(gateway?.failedUnits, ["a.service", "b.service"]);
		const answer = { status: "success", data: { result: [{ metric: {}, value: [1, "NaN"] }] } };
		assert.deepEqual(samplesOf(answer), []);
	});
});

describe("reconcile", () => {
	it("resolves an alert its source no longer names, never one whose source failed", () => {
		const rows = [stored("a")];
		assert.deepEqual(reconcile(rows, { grafana: undefined, gatus: [] }, NOW), { put: [], remove: [] });
		const { put } = reconcile(rows, { grafana: [], gatus: undefined }, NOW);
		assert.deepEqual(
			put.map(({ id, resolvedAt }) => [id, resolvedAt]),
			[["a", NOW]],
		);
	});

	it("writes nothing while nothing changed", () => {
		assert.deepEqual(reconcile([stored("a")], { grafana: [firing("a")], gatus: [] }, NOW), { put: [], remove: [] });
	});

	it("reopens an alert's row, counting only a new start", () => {
		const rows = [stored("a", at(NOW - 1_000), at(NOW - 5_000))];
		const again = reconcile(rows, { grafana: [firing("a")], gatus: [] }, NOW).put[0];
		assert.deepEqual([again?.resolvedAt, again?.times, again?.startedAt], [0, 2, NOW]);
		const same = reconcile(rows, { grafana: [firing("a", at(NOW - 5_000))], gatus: [] }, NOW).put[0];
		assert.deepEqual([same?.resolvedAt, same?.times], [0, 1]);
	});

	it("drops resolved alerts past 30 days or past the most kept, never an active one", () => {
		const old = stored("old", at(NOW - KEEP_RESOLVED_MS));
		assert.deepEqual(reconcile([old, stored("a")], { grafana: undefined, gatus: undefined }, NOW).remove, ["old"]);
		const many = Array.from({ length: KEEP_RESOLVED + 1 }, (_, n) => stored(`r${n}`, at(NOW - n)));
		const none = { grafana: undefined, gatus: undefined };
		assert.deepEqual(reconcile(many, none, NOW).remove, [`r${KEEP_RESOLVED}`]);
	});
});
