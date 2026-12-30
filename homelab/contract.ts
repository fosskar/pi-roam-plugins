// The fleet kind (`fosskar.homelab.fleet`): one per Pi, holding what the monitoring says about the homelab. Admin and
// Owner only: guests never see the fleet or refresh it. Nothing here changes a machine. Data only: every facet imports it.
import {
	admin,
	arr,
	bool,
	EpochMs,
	int,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	type Static,
	str,
	ThingId,
	union,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { defineMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { messages } from "./messages.ts";
import { homelabPlugin } from "./plugin.ts";

/** The Homelab app. */
export const HomelabApp = homelabPlugin.app("app");

const numOrNull = union([num(), nul()]);
const strOrNull = union([str(), nul()]);

/** `unmonitored`: no Telegraf scrape names it; `unknown`: the metrics can't be read now. */
export const Health = oneOf("up", "down", "unmonitored", "unknown");
export type Health = Static<typeof Health>;

/** A host of nixfiles with its live metrics (`null`: not reported). */
export const Machine = obj({
	name: str(),
	class: str(),
	profile: strOrNull,
	address: strOrNull,
	/** Whether Clan manages it (`clan ssh` reaches it). */
	clan: bool(),
	features: arr(str()),
	health: Health,
	uptimeSeconds: numOrNull,
	memoryUsedPercent: numOrNull,
	/** The fullest writable filesystem. */
	diskUsedPercent: numOrNull,
	load: numOrNull,
	cpus: numOrNull,
	failedUnits: arr(str()),
});
export type Machine = Static<typeof Machine>;

/** A Gatus check and its latest result. */
export const Check = obj({ key: str(), name: str(), host: str(), ok: bool(), at: EpochMs });
export type Check = Static<typeof Check>;

/** How the last read of a source went: when it last succeeded (0: never), and why the latest one failed. */
export const Source = obj({ readAt: EpochMs, error: strOrNull });
export type Source = Static<typeof Source>;

export const Fleet = obj({
	machines: arr(Machine),
	checks: arr(Check),
	sources: obj({ inventory: Source, metrics: Source, alerts: Source, gatus: Source }),
});
export type Fleet = Static<typeof Fleet>;

export const Label = obj({ name: str(), value: str() });

/** An alert of Grafana, or a failing Gatus check. One row per alert: firing again reopens its row. */
export const Alert = obj({
	id: str(),
	source: oneOf("grafana", "gatus"),
	name: str(),
	/** The nixfiles host it names; `""`: none. */
	machine: str(),
	summary: str(),
	description: str(),
	labels: arr(Label),
	startedAt: EpochMs,
	/** 0 while it is active. */
	resolvedAt: EpochMs,
	/** How often it fired while its row was kept. */
	times: int(),
});
export type Alert = Static<typeof Alert>;

const FleetKindV1 = homelabPlugin.thing("fleet", {
	version: 1,
	state: { fleet: Fleet, alerts: arr(Alert) },
	methods: {
		/** Reads every source now. */
		refresh: method(),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["fleet", "alerts"] },
		refreshing: { label: messages.message("tickRefresh"), gives: ["read", "refresh"] },
	},
	seed: { name: "Homelab", input: {} },
});

/** A host's hardware as Beszel measures it. Sizes in bytes. */
export const Hardware = obj({
	name: str(),
	cpuPercent: numOrNull,
	cpuModel: str(),
	cores: numOrNull,
	memoryBytes: numOrNull,
	os: str(),
	kernel: str(),
	/** The hottest first. */
	temperatures: arr(obj({ name: str(), celsius: num() })),
	gpus: arr(obj({ name: str(), usagePercent: num(), memoryUsedBytes: num(), memoryBytes: num(), watts: num() })),
	pools: arr(obj({ name: str(), kind: str(), health: str(), bytes: num(), usedBytes: num() })),
	drives: arr(obj({ name: str(), model: str(), state: str(), bytes: num(), celsius: numOrNull, hours: numOrNull })),
});
export type Hardware = Static<typeof Hardware>;

/** What Beszel said last, and how its last read went. */
export const Beszel = obj({ source: Source, hosts: arr(Hardware) });
export type Beszel = Static<typeof Beszel>;

/** A package whose version changes. */
export const Change = obj({ name: str(), from: str(), to: str() });
export type Change = Static<typeof Change>;

/** What a server runs against the main branch. */
export const MachineUpdate = obj({
	name: str(),
	/** `building`: main's system isn't in the store yet; `checking`: not looked at yet. */
	state: oneOf("current", "behind", "building", "checking", "unreachable"),
	/** Since when it runs what it runs (0: unknown). */
	since: EpochMs,
	/** What a deploy would change, what matters first. */
	changes: arr(Change),
});
export type MachineUpdate = Static<typeof MachineUpdate>;

/** The servers against nixfiles' main branch, whose newest commit this is (`""`: not read yet). */
export const Updates = obj({
	source: Source,
	revision: str(),
	subject: str(),
	committedAt: EpochMs,
	machines: arr(MachineUpdate),
});
export type Updates = Static<typeof Updates>;

/** Where the chats are made: the private project "Homelab", and the desk in it; both `""` until the app first opens. */
export const Room = obj({ workspace: str<WorkspaceId>(), desk: str<ThingId>(), folder: opt(str()) });
export type Room = Static<typeof Room>;

const FleetKindV2 = FleetKindV1.evolve(
	(e) =>
		e
			.addState("room", Room)
			.addMethod("openRoom", obj({}), obj({}))
			.addTick("chat", { label: messages.message("tickChat"), gives: ["room", "openRoom"] }),
	{ for: { chat: "people" }, atLeast: { chat: admin } },
);

const FleetKindV3 = FleetKindV2.evolve((e) =>
	e.addState("beszel", Beszel).changeTick("read", { gives: ["fleet", "alerts", "beszel"] }),
);

export const FleetKind = FleetKindV3.evolve((e) =>
	e.addState("updates", Updates).changeTick("read", { gives: ["fleet", "alerts", "beszel", "updates"] }),
);

/**
 * What a chat's agents hold (`fosskar.homelab.desk`): the fleet and its alerts to read, and by holding it the chat's rules
 * and the gate on commands that change something (`worker.ts`). One, in the room; every chat is made below it.
 */
const DeskKindV1 = homelabPlugin.thing("desk", {
	version: 1,
	state: { fleet: Fleet, alerts: arr(Alert) },
	methods: {},
	ticks: { read: { label: messages.message("tickRead"), gives: ["fleet", "alerts"], atLeast: viewer } },
	placeAtLeast: admin,
});

const DeskKindV2 = DeskKindV1.evolve((e) =>
	e.addState("beszel", Beszel).changeTick("read", { gives: ["fleet", "alerts", "beszel"] }),
);

export const DeskKind = DeskKindV2.evolve((e) =>
	e.addState("updates", Updates).changeTick("read", { gives: ["fleet", "alerts", "beszel", "updates"] }),
);

/** A machine in a message: `@nixbox`. The agent reads its facts and alerts with it, from the desk. */
const MachineSubject = obj({ workspace: WorkspaceId, desk: ThingId, machine: str({ min: 1, max: 200 }) });
export type MachineSubject = Static<typeof MachineSubject>;
export const MachineMention = defineMentionType(homelabPlugin.id("machine"), MachineSubject);

/** May the agent run this command? Raised by the gate from the call it parks. */
export const ChangeRequest = homelabPlugin.request("change", {
	version: 1,
	input: obj({ command: str({ max: 20_000 }), what: str({ max: 200 }) }),
	answer: obj({ allow: bool() }),
	answeredBy: { atLeast: admin },
	raisedBy: "agents",
	workerRaise: true,
	// The parked call learns the answer itself: no status entry, so no turn of its own.
	notice: false,
	title: messages.message("changeTitle"),
	describe: ({ what }) => what,
	waiting: "Waiting for your yes",
});
