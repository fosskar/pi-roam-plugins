// What a deploy would change: nix's own words made into packages, what matters first, and each state a server can be in.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import type { MachineUpdate } from "../contract.ts";
import { changesOf, lookAt, ranked, runningOf } from "../updates.ts";

it("keeps packages whose version changed, without what only repeats them", () => {
	const said = [
		"\u001b[1mlinux\u001b[0m: 7.3.8 → 7.3.9, \u001b[31;1m+12.0 KiB\u001b[0m",
		"pi: 1.11.0, 1.11.0-fish → 1.12.0, 1.12.0-fish, 20.4 KiB",
		"pi-ai: 1.11.0.tgz → 1.12.0.tgz",
		"bunker-creds: -52.9 KiB",
		"tern: ∅ → 1.0.4, 3.1 MiB",
		"old: 1.0 → ∅, -3.1 MiB",
	].join("\n");
	assert.deepEqual(changesOf(said), [
		{ name: "linux", from: "7.3.8", to: "7.3.9" },
		{ name: "pi", from: "1.11.0", to: "1.12.0" },
	]);
});

it("puts the kernel first, then what the machine is known for", () => {
	const names = ["zlib", "immich", "linux", "curl"].map((name) => ({ name, from: "1", to: "2" }));
	assert.deepEqual(
		ranked(names, ["Immich"]).map(({ name }) => name),
		["linux", "immich", "curl", "zlib"],
	);
});

it("reads what a machine runs past what ssh says", () => {
	assert.deepEqual(runningOf("Machine a reachable\n/nix/store/x-nixos\n1798023010"), {
		system: "/nix/store/x-nixos",
		since: 1_798_023_010_000,
	});
	assert.equal(runningOf("Connection timed out"), undefined);
});

it("tells the servers apart, and evaluates each once per revision", async () => {
	const evaluated: string[] = [];
	const targets = new Map<string, string>();
	const readers = {
		main: async () => assert.fail(),
		target: async (machine: string) => {
			evaluated.push(machine);
			return `/new-${machine}`;
		},
		running: async (machine: string) =>
			machine === "asleep"
				? undefined
				: { system: machine === "current" ? "/new-current" : "/old", since: 5 as EpochMs },
		changes: async (_from: string, to: string) => (to === "/new-building" ? undefined : []),
	};
	const main = { revision: "r1", subject: "", at: 1 as EpochMs };
	const look = async () => {
		const told: MachineUpdate[] = [];
		const machines = ["asleep", "current", "behind", "building"].map((name) => ({ name, known: [] }));
		await lookAt(machines, main, targets, readers, AbortSignal.timeout(5_000), (update) => told.push(update));
		return Object.fromEntries(told.map(({ name, state }) => [name, state]));
	};
	const states = { asleep: "unreachable", current: "current", behind: "behind", building: "building" };
	assert.deepEqual(await look(), states);
	assert.deepEqual(await look(), states);
	assert.deepEqual(evaluated, ["current", "behind", "building"]);
});

it("keeps going past a failing host, and never tells after abort", async () => {
	const told: MachineUpdate[] = [];
	const main = { revision: "r1", subject: "", at: 1 as EpochMs };
	const machines = ["broken-eval", "broken-diff", "healthy"].map((name) => ({ name, known: [] }));
	const readers = {
		main: async () => assert.fail(),
		target: async (machine: string) => {
			if (machine === "broken-eval") throw new Error("eval failed");
			return `/new-${machine}`;
		},
		running: async () => ({ system: "/old", since: 5 as EpochMs }),
		changes: async (_from: string, to: string) => {
			if (to === "/new-broken-diff") throw new Error("diff failed");
			return [];
		},
	};
	await lookAt(machines, main, new Map(), readers, AbortSignal.timeout(5_000), (update) => told.push(update));
	assert.deepEqual(
		told.map(({ name, state }) => [name, state]),
		[["healthy", "behind"]],
	);

	const aborting = new AbortController();
	const afterAbort: MachineUpdate[] = [];
	await lookAt(
		[{ name: "slow", known: [] }],
		main,
		new Map(),
		{
			...readers,
			target: async () => {
				aborting.abort();
				return "/old";
			},
		},
		aborting.signal,
		(update) => afterAbort.push(update),
	);
	assert.deepEqual(afterAbort, []);
});
