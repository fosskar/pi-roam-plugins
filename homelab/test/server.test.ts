// The fleet on the server, its sources the test's: a poll fills it, a failed read says so and resolves nothing, and
// only an Admin/Owner can read or refresh it.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, defineFacet, type EpochMs, until } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { type Fleet, FleetKind } from "../contract.ts";
import { type Readers, serveMonitor } from "../monitor.ts";
import { homelabPlugin } from "../plugin.ts";
import { serveFleet } from "../server.ts";
import type { Firing } from "../sources.ts";
import type { UpdateReaders } from "../updates.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const FIRING: Firing = {
	id: "a",
	source: "grafana",
	name: "Disk full",
	machine: "nixbox",
	summary: "",
	description: "",
	labels: [],
	startedAt: 1 as EpochMs,
};

let firing: readonly Firing[] | Error;
const readers: Readers = {
	inventory: async () => [
		{ name: "nixbox", class: "nixos", profile: "server", address: "192.168.20.200", clan: true, features: ["zfs"] },
	],
	metrics: async () => new Map([["nixbox", { health: "up" as const }]]),
	alerts: async () => {
		if (firing instanceof Error) throw firing;
		return firing;
	},
	gatus: async () => ({ checks: [], firing: [] }),
	devices: async () => new Map(),
	beszel: async () => ({ hardware: [], metrics: new Map() }),
};

const updateReaders: UpdateReaders = {
	main: async () => ({ revision: "abc", subject: "flake: update", at: 1 as EpochMs }),
	target: async (machine) => `/nix/store/new-${machine}`,
	running: async () => ({ system: "/nix/store/old", since: 1 as EpochMs }),
	changes: async () => [{ name: "linux", from: "7.3.8", to: "7.3.9" }],
};

let k: KindServer<typeof FleetKind>;
beforeEach(async () => {
	firing = [FIRING];
	const server = defineFacet((host) => {
		serveMonitor(host, readers, updateReaders);
		serveFleet(host);
	});
	k = await kindServer({ name: homelabPlugin.name, root: ROOT, server }, FleetKind, context);
});
afterEach(() => k.close());

/** The seeded fleet. */
const seeded = () =>
	k.host.root(
		async (ctx) =>
			until((await ctx.get(OneThing, { kind: FleetKind.name })).thing, (id) => id !== "", within("the seed", ctx)),
		context,
	) as Promise<Parameters<typeof k.holding>[2]>;

it("fills from a poll, resolves nothing while a source fails, and resolves once it answers", async () => {
	const ann = await k.person("Ann");
	const fleet = await seeded();
	await k.role(k.pi, fleet, { kind: "person", person: ann.person }, "admin");
	await k.holding(ann, k.pi, fleet, async (ref, ctx) => {
		const now = await until(ref.fleet!, (value: Fleet) => value.machines.length === 1, within("the machines", ctx));
		assert.equal(now.machines[0]?.health, "up");
		await until(ref.alerts!, (alerts) => alerts.length === 1, within("the alert", ctx));
		firing = new Error("HTTP 502");
		await ref.refresh!(ctx);
		await until(ref.fleet!, (value) => value.sources.alerts.error === "HTTP 502", within("the failure", ctx));
		assert.equal(ref.alerts!.value[0]?.resolvedAt, 0);
		firing = [];
		await ref.refresh!(ctx);
		await until(ref.alerts!, (alerts) => alerts[0]!.resolvedAt > 0, within("the resolution", ctx));
	});
});

it("denies non-admins (viewer, participant, editor)", async () => {
	const fleet = await seeded();
	for (const role of ["viewer", "participant", "editor"] as const) {
		const guest = await k.person(`Guest-${role}`);
		await k.role(k.pi, fleet, { kind: "person", person: guest.person }, role);
		await assert.rejects(() => k.holding(guest, k.pi, fleet, async () => {}));
	}
});

it("compares what a server runs with the main branch", async () => {
	const ann = await k.person("Ann");
	const fleet = await seeded();
	await k.role(k.pi, fleet, { kind: "person", person: ann.person }, "admin");
	await k.holding(ann, k.pi, fleet, async (ref, ctx) => {
		const { machines, revision } = await until(
			ref.updates!,
			(updates) => updates.machines[0]?.state === "behind",
			within("the comparison", ctx),
		);
		assert.equal(revision, "abc");
		assert.deepEqual(machines[0]?.changes, [{ name: "linux", from: "7.3.8", to: "7.3.9" }]);
	});
});
