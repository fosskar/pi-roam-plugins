// Sharing on the server: the doors made, the gate, and until when it is open. The end is kept: a Pi
// restarted meanwhile opens its gate again, and sharing left on by accident ends by itself. The public address itself is
// a permanent service in NetBird and leads nowhere while the gate is closed.
import { createHash, randomBytes } from "node:crypto";
import {
	arr,
	bool,
	contribute,
	type FacetHost,
	INVITE_PATH,
	int,
	invalid,
	method,
	obj,
	type PiRoamPrincipal,
	reportError,
	str,
} from "@earendil-works/pi-roam/v1";
import { Http, type PublicAddress, PublicAddresses, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { DAYS, Status } from "./contract.ts";
import { createGate, type Gate } from "./gate.ts";
import type { Machine, ShareConfig } from "./machine.ts";
import { messages } from "./messages.ts";
import { netbirdSharePlugin } from "./plugin.ts";

/** How long a door lets its guest's browser back in. Their role in Pi may end sooner, and decides. */
const DOOR_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
/** The most doors kept, the oldest going first. */
const DOORS_MAX = 200;
/** How long links go through NetBird at most, should the page that asked be gone without a word. */
const VIA_MS = 10 * 60 * 1000;
/** How often the gate is brought in line with the machine and the end. */
const LOOK_MS = 10_000;

/** The doors, each by its key's hash: the key itself is only in its link and its guest's cookie. */
const Doors = netbirdSharePlugin.document("doors", {
	schema: obj({ doors: arr(obj({ hash: str(), until: int() })) }),
	version: 1,
	persist: true,
	checkpointWhen: () => true,
	initial: () => ({ doors: [] }),
});

/** Until when sharing is on (milliseconds since the epoch), 0 when it was stopped. */
const Opening = netbirdSharePlugin.document("opening", {
	schema: obj({ until: int() }),
	version: 1,
	persist: true,
	checkpointWhen: () => true,
	initial: () => ({ until: 0 }),
});

export const Sharing = netbirdSharePlugin.local("sharing-store", {
	version: 1,
	params: {},
	members: {
		status: Status,
		origin: str(),
		until: int(),
		via: bool(),
		setVia: method(obj({ on: bool(), base: str(), days: int() }), obj({})),
		stop: method(obj({}), obj({})),
	},
});

/** Serves `Sharing` on `host` for `machine`, and holds it for the plugin's life. */
export function serveSharing(host: FacetHost<PiRoamPrincipal>, machine: Machine): void {
	host.serve(Sharing, (_params, self) => {
		const stored = self.document(Doors);
		const opening = self.document(Opening);
		const runtime = self.registry(ServerRuntime);
		const status = self.writable<"off" | "on" | "waiting" | "unavailable">("off");
		const origin = self.writable("");
		const until = self.writable(0);
		self.contribute(
			Http,
			self.derive([status, origin], ([now, at]) => ({ hosts: now === "on" && at !== "" ? [new URL(at).host] : [] })),
		);
		// While set, Pi's own invite links start at a door of the gate.
		const via = self.writable<{ readonly address: PublicAddress; readonly until: number } | undefined>(undefined);
		self.contribute(
			PublicAddresses,
			self.derive([via], ([now]) => now?.address ?? null),
		);
		let gate: { readonly made: Gate; readonly at: string } | undefined;
		// One change of the gate at a time.
		let queue: Promise<unknown> = Promise.resolve();
		const alone = <T>(run: () => Promise<T>): Promise<T> => {
			const next = queue.then(run, run);
			queue = next.catch(() => {});
			return next;
		};
		const knows = (key: string) => {
			const hash = hashOf(key);
			return stored.value.doors.some((door) => door.hash === hash && door.until > Date.now());
		};
		/** Opens the gate at NetBird's address; `false` while it has none. */
		const openGate = async (config: ShareConfig): Promise<boolean> => {
			const address = machine.address(config);
			const at = address === undefined ? undefined : `${address}:${config.port}`;
			if (gate !== undefined && gate.at === at) return true;
			await closeGate();
			if (address === undefined || at === undefined) return false;
			const made = createGate({
				port: () => runtime.value.listening()?.port,
				knows,
				host: () => (URL.canParse(origin.value) ? new URL(origin.value).host : ""),
				invitePath: INVITE_PATH,
				cookieSeconds: (DOOR_DAYS * DAY_MS) / 1000,
			});
			await new Promise<void>((done, fail) => {
				made.server.once("error", fail);
				made.server.listen(config.port, address, () => {
					made.server.off("error", fail);
					done();
				});
			});
			gate = { made, at };
			return true;
		};
		/** Closes the server alone: at the plugin's end nothing may be set any more. */
		const dropGate = async () => {
			const was = gate;
			gate = undefined;
			await was?.made.close();
		};
		const closeGate = async () => {
			via.set(undefined);
			await dropGate();
		};
		/** Brings the gate and the status in line with the end and the machine. */
		const look = async () => {
			if (via.value !== undefined && via.value.until < Date.now()) via.set(undefined);
			const config = await machine.config();
			const end = opening.value.until;
			const wanted = config !== undefined && end > Date.now();
			until.set(wanted ? end : 0);
			if (config !== undefined) origin.set(new URL(config.origin).origin);
			if (!wanted) {
				await closeGate();
				status.set(config === undefined ? "unavailable" : "off");
				return;
			}
			status.set((await openGate(config)) ? "on" : "waiting");
		};
		self.onLive(async (ctx) => {
			const signal = ctx.abortSignal;
			try {
				while (!signal?.aborted) {
					await alone(look).catch((error: unknown) =>
						reportError("netbird-share: opening or closing the gate", error, ctx),
					);
					await pause(LOOK_MS, signal);
				}
			} finally {
				await alone(dropGate);
			}
		});
		return {
			status: self.derive([status], ([now]) => now),
			origin: self.derive([origin], ([now]) => now),
			until: self.derive([until], ([now]) => now),
			via: self.derive([via], ([now]) => now !== undefined),
			setVia: async ({ on, base, days }, ctx) => {
				if (!on) {
					via.set(undefined);
					return {};
				}
				if (!URL.canParse(base) || new URL(base).origin !== base)
					throw invalid("args", "netbird-share: base is no origin");
				if (!DAYS.some((offered) => offered === days)) throw invalid("args", "netbird-share: days is none offered");
				await alone(async () => {
					const config = await machine.config();
					if (config === undefined) throw refusal("unavailable");
					if (machine.address(config) === undefined) throw refusal("netbirdDown");
					await opening.change((draft) => {
						draft.until = Math.max(draft.until, Date.now() + days * DAY_MS);
					}, ctx);
					await look();
				});
				const key = randomBytes(32).toString("base64url");
				const now = Date.now();
				await stored.change((draft) => {
					const kept = draft.doors.filter(({ until }) => until > now).slice(-(DOORS_MAX - 1));
					draft.doors = [...kept, { hash: hashOf(key), until: now + DOOR_DAYS * DAY_MS }];
				}, ctx);
				// Pi adds `/<invite>.<secret>`: after the `#`, so it stays in the guest's browser.
				const joinUrl = `${origin.value}/s/${key}#`;
				via.set({ address: { kind: "relay", base, joinUrl }, until: now + VIA_MS });
				return {};
			},
			stop: async (_args, ctx) => {
				await alone(async () => {
					// Guests are cut off even if keeping it fails.
					await closeGate();
					await opening.change((draft) => {
						draft.until = 0;
					}, ctx);
					await look();
				});
				return {};
			},
		};
	});
	contribute(host, netbirdSharePlugin.id("holder"), (object) => {
		object.get(Sharing, {});
	});
}

function refusal(key: "unavailable" | "netbirdDown") {
	return invalid("args", `netbird-share: ${key}`, { message: messages.message(key) });
}

function hashOf(key: string): string {
	return createHash("sha256").update(key).digest("hex");
}

function pause(ms: number, signal?: AbortSignal): Promise<void> {
	return new Promise((done) => {
		if (signal?.aborted) return done();
		const end = () => {
			clearTimeout(timer);
			signal?.removeEventListener("abort", end);
			done();
		};
		const timer = setTimeout(end, ms);
		signal?.addEventListener("abort", end);
	});
}
