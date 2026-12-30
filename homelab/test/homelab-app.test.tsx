// The app on page stand-ins: the machines, one machine and its way back, the alerts, and a source that can't be read.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
	constant,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type JsonValue,
	type SessionId,
	type Static,
	sessionOf,
} from "@earendil-works/pi-roam/v1";
import { AgentConversation, type Send, SessionPresence, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	type PageStandInsOptions,
	pageStandIns,
	standIn,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { type Alert, DeskKind, type Fleet, FleetKind, HomelabApp, type Machine, type Updates } from "../contract.ts";
import homelabWeb from "../web.tsx";

const pi = ids.workspace("pi");
const fleetThing = ids.thing("fleet", FleetKind);
const deskThing = ids.thing("desk", DeskKind);
const READ = { readAt: 1 as EpochMs, error: null };

const machine = (name: string, more: Partial<Machine>): Machine => ({
	name,
	class: "nixos",
	profile: "server",
	address: "192.168.20.200",
	clan: true,
	features: ["zfs"],
	health: "up",
	uptimeSeconds: 200_000,
	memoryUsedPercent: 55.4,
	diskUsedPercent: 88,
	load: 1,
	cpus: 8,
	failedUnits: [],
	...more,
});

const FLEET: Fleet = {
	machines: [machine("nixbox", {}), machine("laptop", { health: "unmonitored", features: [] })],
	checks: [{ key: "_immich", name: "Immich", host: "nixbox", ok: true, at: 1 as EpochMs }],
	sources: { inventory: READ, metrics: READ, alerts: READ, gatus: { ...READ, error: "HTTP 502" } },
};

const UPDATES: Updates = {
	source: READ,
	revision: "0123456789abcdef",
	subject: "flake: update nixpkgs",
	committedAt: 1 as EpochMs,
	machines: [
		{
			name: "nixbox",
			state: "behind",
			since: 1 as EpochMs,
			changes: Array.from({ length: 8 }, (_, index) => ({ name: `package${index}`, from: "1", to: "2" })),
		},
		{ name: "laptop", state: "unreachable", since: 0 as EpochMs, changes: [] },
	],
};

const ALERT: Alert = {
	id: "a",
	source: "grafana",
	name: "Disk full",
	machine: "nixbox",
	summary: "tank is full",
	description: "",
	labels: [],
	startedAt: 1 as EpochMs,
	resolvedAt: 0 as EpochMs,
	times: 1,
};

function Page() {
	return <PageView current page={usePageView()} />;
}

let page: PageStandIns;
async function openHomelab(
	more: {
		readonly children?: NonNullable<PageStandInsOptions["tree"]>["children"];
		readonly serve?: PageStandInsOptions["serve"];
	} = {},
) {
	const fleet = standInValue<Fleet>(FLEET);
	const alerts = standInValue<Alert[]>([
		ALERT,
		{ ...ALERT, id: "b", name: "Old one", resolvedAt: 2 as EpochMs },
		{ ...ALERT, id: "c", name: "Machines reboot required after update" },
	]);
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [
					{ thing: fleetThing, kind: FleetKind.name, name: "Homelab", ticks: ["read", "refreshing", "chat"] },
				],
				...(more.children === undefined ? {} : { children: more.children }),
			},
			serve: [
				standIn(FleetKind, ({ self }) => ({
					fleet: () => fleet.watch(self),
					alerts: () => alerts.watch(self),
					beszel: () => standInValue({ source: READ, hosts: [] }).watch(self),
					updates: () => standInValue<Updates>(UPDATES).watch(self),
					refresh: async () => null,
					room: () => standInValue({ workspace: pi, desk: deskThing }).watch(self),
					openRoom: async () => ({}),
				})),
				...(more.serve ?? []),
			],
			builtIns: [
				"things",
				"transcript",
				"mentions",
				"preferences",
				"home",
				"coding",
				"commands",
				"sessions",
				"providers",
			],
			facets: [{ name: "fosskar.homelab", facet: homelabWeb }],
			address: `/?app=${HomelabApp}`,
		},
		context,
	);
	page.render(<Page />);
}
beforeEach(() => openHomelab());
afterEach(() => page.close(context));

const button = (name: string | RegExp) => page.screen.findByRole("button", { name });

it("lists the machines, and opens one with its readings, checks and alerts", async () => {
	await page.user.click(await button("List"));
	assert.ok(document.querySelector('[data-homelab-unreachable="gatus"]') !== null, "Gatus' failure is said");
	await page.screen.findByText("1 needs you");
	await page.user.click(await button(/^nixbox/));
	await page.screen.findByRole("heading", { name: "nixbox" });
	await page.user.click(await page.screen.findByRole("tab", { name: /^Services/ }));
	assert.match((await page.screen.findByRole("tabpanel", { name: "Services" })).textContent ?? "", /Immich/);
	await page.user.click((await page.screen.findAllByRole("button", { name: "Machines" })).at(-1)!);
	await button(/laptop/);
	assert.deepEqual(page.errors, []);
});

it("shows what needs you, what can wait and what resolved apart", async () => {
	await page.user.click(await button("Alerts, 1 need you"));
	const section = async (name: string) => (await page.screen.findByRole("region", { name })).textContent ?? "";
	assert.ok((await section("Needs you")).includes("Disk full"));
	assert.ok((await section("Can wait")).includes("Reboot required"));
	assert.ok((await section("Resolved")).includes("Old one"));
	assert.deepEqual(page.errors, []);
});

it("puts the machine whose Ask was pressed into the message", async () => {
	await page.user.click(await button("List"));
	await page.user.click((await page.screen.findAllByRole("button", { name: "Ask" }))[0]!);
	await waitFor(() => assert.match(document.querySelector("[data-composer-field]")?.textContent ?? "", /nixbox/));
	assert.deepEqual(page.errors, []);
});

it("says what an update brings, all of it on a press, and offers to deploy only what is behind", async () => {
	await page.user.click(await button("Updates, 1 ready"));
	await page.screen.findByText(/8 updates ready/);
	assert.equal(page.screen.queryByText("package7"), null);
	await page.user.click(await button("Show all 8"));
	await page.screen.findByText("package7");
	assert.equal(page.screen.getAllByRole("button", { name: "Deploy" }).length, 1);
	assert.deepEqual(page.errors, []);
});

it("opens Orchestrator by default, allows New chat, and reuses Orchestrator for Investigate", async () => {
	await page.close(context);
	const orchestrator = ids.workspace("orchestrator");
	const other = ids.workspace("other");
	const submitted: { readonly session: SessionId; readonly input: Static<typeof Send> }[] = [];
	const view = standInValue<null>(null);
	const returned = standInValue<JsonValue[]>([]);
	const presenceCount = standInValue<number>(1);
	const presenceFirst = standInValue<JsonValue[]>([]);
	await openHomelab({
		children: [
			{
				workspace: other,
				kind: SessionWorkspace.name,
				name: "Other chat",
				facts: { touchedAt: 20 as EpochMs },
			},
			{
				workspace: orchestrator,
				kind: SessionWorkspace.name,
				name: "Orchestrator",
				facts: { touchedAt: 10 as EpochMs },
			},
		],
		serve: [
			{
				session: sessionOf(orchestrator),
				serve: (host) => {
					host.serve(
						AgentConversation,
						({ session }, _principal, _admitted, self) =>
							({
								view: () => view.watch(self),
								returned: () => returned.watch(self),
								entries: async () => ({ entries: [], hasMore: false }),
								image: async () => new Uint8Array(),
								submit: async (input: Static<typeof Send>) => {
									submitted.push({ session, input });
								},
								withdraw: async () => ({ kind: "not_found" }),
								take: async () => false,
								abort: async () => {},
								compact: async () => {},
								cancelCompaction: async () => {},
							}) as never,
						{ admit: () => constant({ kind: "allow", value: { granted: ["read", "send"] } }) as never },
					);
				},
			},
			{
				serve: (host) => {
					host.serve(
						SessionPresence,
						(_params, _principal, _admitted, self) =>
							({
								count: presenceCount.watch(self),
								first: presenceFirst.watch(self),
							}) as never,
						{ admit: () => constant({ kind: "allow", value: {} }) as never },
					);
				},
			},
		],
	});
	// Opens Orchestrator by default instead of the newer Other chat or NewChat.
	await page.screen.findByText("Orchestrator");
	assert.equal(page.screen.queryByRole("heading", { name: "What should I look at?" }), null);

	// Clicking New chat opens NewChat without snapping back to Orchestrator.
	await page.user.click(await button("New chat"));
	await page.screen.findByRole("heading", { name: "What should I look at?" });

	// Clicking Investigate from Alerts while on NewChat reuses Orchestrator instead of creating a new session.
	await page.user.click(await button("Alerts, 1 need you"));
	await page.user.click((await page.screen.findAllByRole("button", { name: "Investigate" }))[0]!);
	await waitFor(() => assert.equal(submitted.length, 1));
	assert.equal(submitted[0]!.session, orchestrator);
	assert.equal(submitted[0]!.input.whenBusy, "steer");
	await page.screen.findByText("Orchestrator");

	// Clicking Deploy while Orchestrator is open also reuses Orchestrator.
	await page.user.click(await button("Updates, 1 ready"));
	await page.user.click(await button("Deploy"));
	await waitFor(() => assert.equal(submitted.length, 2));
	assert.equal(submitted[1]!.session, orchestrator);
	assert.equal(submitted[1]!.input.whenBusy, "steer");
	assert.deepEqual(page.errors, []);
});
