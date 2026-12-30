// Coding opens on the session last used on this device, in place of Pi's start screen. New session still starts one.
import { PI_WORKSPACE, str, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	homePath,
	navigate,
	plugin,
	useCommand,
	useLinks,
	useLocate,
	useMe,
	usePageSlot,
	usePageView,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useLayoutEffect } from "react";
import { messages } from "./messages.ts";

/** The session Coding showed last. */
const Last = plugin("fosskar.live-rail").pageSlot<string | null>("last-session", {
	initial: null,
	stored: { version: 1, schema: str() },
});

/** Keeps which session Coding shows, and opens it where Coding shows none; `newest`: the one to open if it is gone. */
export function useLastSession(newest: WorkspaceId | undefined): void {
	const page = usePageView();
	const links = useLinks();
	// A stored slot is read once the page knows its person.
	const known = useMe() !== undefined;
	const [last, keep] = usePageSlot(Last);
	const coding = page.kind === "app" && page.app.id === CodingApp ? page : undefined;
	const end = coding?.path.at(-1);
	const shown = end?.kind === SessionWorkspace.name ? end.workspace : undefined;
	useEffect(() => {
		if (shown !== undefined) keep(shown);
	}, [shown, keep]);
	// Coding's bare address: its tab, its tile on Home. New session, Settings and the Inbox name a piece.
	const bare = known && coding !== undefined && coding.target === undefined && coding.piece.length === 0;
	const kept = last === null ? undefined : (last as WorkspaceId);
	const found = useLocate(bare && kept !== undefined ? { kind: "workspace", workspace: kept } : undefined);
	const gone = kept === undefined || found.kind === "unavailable" || found.kind === "failed";
	const to = !bare ? undefined : gone ? newest : found.kind === "ready" ? kept : undefined;
	useLayoutEffect(() => {
		// In place: Back leaves Coding, never lands on the bare address again.
		if (to !== undefined) links.replace({ kind: "workspace", workspace: to });
	}, [to, links]);
}

const INFO = ["info"] as const;
const NEW_SESSION = { id: "pi.coding.new-session", title: messages.message("newSession") } as const;

/** Outside Coding, Pi's New session goes to Coding's bare address: here to the start screen by its own. */
export function NewSessionHold() {
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const root = pi.kind === "ready" ? pi.held.data.info.workspace : undefined;
	useCommand(NEW_SESSION, root === undefined ? undefined : () => navigate(homePath(["~new", root], CodingApp)));
	return null;
}
