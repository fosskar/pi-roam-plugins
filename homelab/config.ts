// Where this homelab's data is, and the few facts the sources don't say themselves. Read by the server facet and, for
// links and layout, by the page.

export const GRAFANA = "https://grafana.nx3.eu";
export const GATUS = "https://gatus.nx3.eu";

/** Beszel's machines, as nixfiles' homepage publishes them (`homepage-beszel-export`), and when that file is too old. */
export const BESZEL = "https://home.nx3.eu/machines.json";
export const BESZEL_STALE_MS = 5 * 60_000;

/** Grafana's VictoriaMetrics datasource: read through Grafana, whose anonymous viewer needs no credential. */
export const METRICS_DATASOURCE = "P4169E866C3094E38";

/** How often health and alerts are read. */
export const POLL_MS = 60_000;

/** How often the inventory is evaluated again. */
export const INVENTORY_MS = 10 * 60_000;

/** Where nixbot puts the systems it built. */
export const CACHE = "http://nixworker.lan:3902";

/** How often what the servers run is compared with the main branch. */
export const UPDATES_MS = 5 * 60_000;

/** How long a resolved alert is kept. */
export const KEEP_RESOLVED_MS = 30 * 24 * 60 * 60_000;

/** Machine names in the monitoring data that nixfiles spells differently. */
const MONITORED_AS: Readonly<Record<string, string>> = { openwrt: "router" };

/** The host running most services: a Gatus check belongs to it unless `CHECK_HOSTS` says otherwise. */
const MAIN_HOST = "nixbox";

/** Gatus checks (by key) of services on another host: Gatus itself doesn't say where a service runs. */
const CHECK_HOSTS: Readonly<Record<string, string>> = {
	"_immich-ml": "nixworker",
	_nixbot: "nixworker",
	"_pi-roam": "nixworker",
	_radicle: "nixworker",
	"_tangled-knot": "nixworker",
	_netbird: "gateway",
	"_iroh-relay": "gateway",
	"_home-assistant": "ha-green",
};

/** The nixfiles host a monitoring label names. */
export const hostOfLabel = (label: string): string => MONITORED_AS[label] ?? label;

/** Beszel's systems that nixfiles spells differently. */
const IN_BESZEL_AS: Readonly<Record<string, string>> = { openwrt: "router", "openwrt-ap": "ap" };

/** The nixfiles host Beszel calls `system`. */
export const hostOfBeszel = (system: string): string => IN_BESZEL_AS[system] ?? system;

/** The monitoring label of a nixfiles host. */
export const labelOfHost = (host: string): string =>
	Object.keys(MONITORED_AS).find((label) => MONITORED_AS[label] === host) ?? host;

/** The host Gatus check `key` is about. */
export const hostOfCheck = (key: string): string => CHECK_HOSTS[key] ?? MAIN_HOST;

/** Whether Grafana has a dashboard with this host in it: `ap` is only in Beszel. */
export const inGrafana = (host: string): boolean => host !== "ap" && deviceOf(host) === undefined;

/** What each host is drawn as; one left out is drawn as an outline. */
export const DRAWN_AS = {
	/** A JMCD 9S2, its management card before it. */
	nixbox: "nixbox",
	/** A Minisforum MS-A2. */
	nixworker: "msa2",
	gateway: "hosted",
	/** A Home Assistant Green. */
	"ha-green": "hagreen",
	desktop: "desktop",
	/** A Framework Laptop 13. */
	laptop: "framework",
	/** A GL.iNet Flint 2. */
	router: "flint2",
	/** A Zyxel NWA50AX Pro. */
	ap: "nwa50",
	"jetkvm-ha": "jetkvm",
	"jetkvm-nixworker": "jetkvm",
	"nixbox-bmc": "bmc",
	printer: "printer",
} as const;

/** A thing with a page of its own. */
export type Device = {
	readonly kind: "kvm" | "bmc" | "printer";
	readonly url: string;
	/** The server it is the console of. */
	readonly of?: string;
	/** Whether it is a part of that server: the two stand on one plate, and next to each other in the list. */
	readonly within?: boolean;
	/** Whether this Pi can reach it: the router lets nothing from the servers' network into the home network. */
	readonly reachable: boolean;
};

/** The devices of nixfiles' `machines/devices.nix`, with the pages its homepage links to. */
export const DEVICES: Readonly<Record<string, Device>> = {
	"jetkvm-ha": { kind: "kvm", url: "http://jetkvm-ha.lan", of: "ha-green", reachable: false },
	"jetkvm-nixworker": { kind: "kvm", url: "http://192.168.20.211", of: "nixworker", reachable: true },
	"nixbox-bmc": { kind: "bmc", url: "https://192.168.20.205", of: "nixbox", within: true, reachable: true },
	printer: { kind: "printer", url: "http://192.168.10.153", reachable: false },
};

/** Device `name`; `undefined` for a machine that is none. */
export const deviceOf = (name: string): Device | undefined =>
	Object.hasOwn(DEVICES, name) ? DEVICES[name] : undefined;

/** The devices that are server `name`'s consoles. */
export const consolesOf = (name: string): readonly (readonly [string, Device])[] =>
	Object.entries(DEVICES).filter(([, device]) => device.of === name);

/** An alert that can wait: it shows, but it isn't counted as needing you. */
export const canWait = (alertName: string): boolean => /reboot required/i.test(alertName);

/** How full a disk is shown as a problem: Grafana's own threshold. */
export const DISK_FULL = 85;
export const MEMORY_FULL = 90;
export const CPU_BUSY = 90;

/** The server machine `name` is a part of; `undefined` for one that stands alone. */
export const partOf = (name: string): string | undefined => {
	const device = deviceOf(name);
	return device?.within === true ? device.of : undefined;
};

/** The app's colours (`theme.module.css`), as nixfiles' `desktop/theme.nix` has them: "grey-teal" or "pi-jade". */
export const THEME: "grey-teal" | "pi-jade" = "grey-teal";
