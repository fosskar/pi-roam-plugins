// What Beszel's file becomes: nixfiles' names, hardware by machine, and metrics only where Grafana has none.
import assert from "node:assert/strict";
import { it } from "node:test";
import { beszelOf, filledIn, withBeszelMemory } from "../beszel.ts";
import { machinesOf } from "../sources.ts";

const FILE = {
	machines: [
		{
			name: "openwrt-ap",
			status: "up",
			cpu: 2,
			mem: 30,
			disk: 10,
			load: [0.1, 0.2, 0.3],
			uptime: 100,
			cores: 4,
			temps: { a: 40, b: 55 },
			gpus: [],
		},
		{ name: "nixbox", status: "down", mem: 50, temps: null, gpus: null },
	],
	pools: [{ system: "nixbox", name: "tank", kind: "zfs", health: "ONLINE", size: 10, alloc: 4 }],
	drives: [{ system: "nixbox", name: "/dev/sda", model: "X", serial: "SECRET", state: "PASSED", temp: 30 }],
};

it("names machines as nixfiles does, each with its own parts and no serial number", () => {
	const { hardware } = beszelOf(FILE);
	assert.deepEqual(
		hardware.map(({ name, drives, pools }) => [name, drives.length, pools.length]),
		[
			["ap", 0, 0],
			["nixbox", 1, 1],
		],
	);
	assert.deepEqual(hardware[0]?.temperatures[0], { name: "b", celsius: 55 });
	assert.ok(!JSON.stringify(hardware).includes("SECRET"));
	assert.throws(() => beszelOf({ error: "x" }));
});

it("fills in a machine Grafana doesn't know, and leaves the others Grafana's", () => {
	const host = { class: "nixos", profile: null, address: null, clan: true, features: [] };
	const grafana = new Map([["nixbox", { health: "up" as const, memoryUsedPercent: 55 }]]);
	const [ap, nixbox] = machinesOf(
		[
			{ ...host, name: "ap" },
			{ ...host, name: "nixbox" },
		],
		filledIn(grafana, beszelOf(FILE).metrics),
	);
	assert.deepEqual([ap?.health, ap?.memoryUsedPercent, ap?.load], ["up", 30, 0.1]);
	assert.deepEqual([nixbox?.health, nixbox?.memoryUsedPercent], ["up", 55]);
	assert.equal(filledIn(undefined, undefined), undefined);
});

it("takes memory from Beszel, which leaves ZFS's cache out, and only that", () => {
	const grafana = new Map([["ap", { health: "up" as const, memoryUsedPercent: 59, diskUsedPercent: 88 }]]);
	const { metrics } = beszelOf(FILE);
	assert.deepEqual(withBeszelMemory(grafana, metrics)?.get("ap"), {
		health: "up",
		memoryUsedPercent: 30,
		diskUsedPercent: 88,
	});
	assert.equal(withBeszelMemory(grafana, undefined)?.get("ap")?.memoryUsedPercent, 59);
});
