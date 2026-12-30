// The sharing kind: one thing at Pi that says whether public sharing is on and turns it on and off. Turning it on
// exposes this Pi's gate to the internet, so everything but reading is Admin's of Pi, for people and agents alike.
import { bool, int, method, obj, oneOf, str, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { netbirdSharePlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

/**
 * `waiting`: turned on, but NetBird's interface is down; it goes on by itself once that is back. `unavailable`: this
 * machine has no public address (`/etc/pi-roam-share.json`).
 */
export const Status = oneOf("off", "on", "waiting", "unavailable");

/** For how many days sharing may be turned on. */
export const DAYS = [1, 7, 30] as const;

export const SharingKind = netbirdSharePlugin.thing("sharing", {
	version: 1,
	seed: { name: "Share via NetBird", input: {} },
	input: obj({}),
	state: { status: Status, origin: str(), until: int(), via: bool() },
	methods: {
		/**
		 * Whether the invite links Pi makes from now on go through NetBird, turning sharing on for `days` (one of
		 * `DAYS`) from now; a later end already set stays. Ends by itself after a few minutes. `base`: the origin of the page asking, where copied addresses still start.
		 */
		setVia: method(obj({ on: bool(), base: str(), days: int() }), obj({})),
		/** Closes the gate: the public address leads nowhere. */
		stop: method(obj({}), obj({})),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["status", "origin", "until", "via"], atLeast: viewer },
		edit: { label: messages.message("tickEdit"), gives: ["read", "setVia", "stop"] },
	},
});
