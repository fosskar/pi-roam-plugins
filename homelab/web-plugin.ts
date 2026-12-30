// The plugin's names on the page: what it keeps per person and device.
import { int, map, nul, obj, oneOf, SessionId, union } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";

const homelabWeb = plugin("fosskar.homelab");

/** The chat beside the homelab, so a reload comes back to it; none: a new one. */
export const ChatSlot = homelabWeb.pageSlot("chat", {
	initial: null,
	stored: { version: 1, schema: union([SessionId, nul()]) },
});

/** Where the person put machines on the map; none: the usual places. */
export const MapPlaces = homelabWeb.pageSlot("map-places", {
	initial: {} as Record<string, { column: number; row: number }>,
	stored: { version: 1, schema: map(obj({ column: int(), row: int() })) },
});

/** How wide the agent may be, in pixels. */
export const AGENT_WIDTH = { least: 320, usual: 420, most: 680 };

export const AgentWidth = homelabWeb.pageSlot("agent-width", {
	initial: AGENT_WIDTH.usual,
	stored: { version: 1, schema: int() },
});

/** What a phone shows the machines as: the list until the person picks the map there. */
export const PhoneView = homelabWeb.pageSlot("phone-view", {
	initial: "list" as "map" | "list",
	stored: { version: 1, schema: oneOf("map", "list") },
});
