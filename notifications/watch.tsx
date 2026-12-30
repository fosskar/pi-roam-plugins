// The page hold: watches the sessions and the Inbox while notifications are on, and tells what is new while the
// person is not looking at this page.
import { bool, PI_WORKSPACE, type RequestId, RequestInbox } from "@earendil-works/pi-roam/v1";
import {
	plugin,
	useAction,
	useHeld,
	useLinks,
	useMessages,
	usePageSlot,
	useSelection,
} from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useRef } from "react";
import { WatchedSessions } from "./contract.ts";
import { messages } from "./messages.ts";
import { look, type News, type Seen, type SessionRow } from "./news.ts";
import { show } from "./notify.ts";
import { notificationsPlugin } from "./plugin.ts";

/** Whether this browser notifies: kept per person and device, as the browser's own permission is. */
export const Enabled = plugin("fosskar.notifications").pageSlot<boolean>("enabled", {
	initial: false,
	stored: { version: 1, schema: bool() },
});

export function NotificationsHold() {
	const [enabled] = usePageSlot(Enabled);
	return enabled ? <Watch /> : null;
}

const SCREEN = { screen: notificationsPlugin.id("watch") } as const;
const REVISION = ["revision"] as const;
/** The newest requests looked at; the Inbox lists them all. */
const LIMIT = 50;

function Watch() {
	const { t } = useMessages(messages);
	const links = useLinks();
	const tell = useCallback(
		({ kind, session, name, key }: News) => {
			if (document.hasFocus()) return;
			show(name, t(kind), `${session}:${key}`, () => links.open({ kind: "workspace", workspace: session }));
		},
		[t, links],
	);
	const list = useSelection(WatchedSessions, { workspace: PI_WORKSPACE, ...SCREEN });
	const rows = list.kind === "ready" ? list.rows : undefined;
	useSessionNews(rows, tell);
	useRequestNews(rows, tell);
	return null;
}

function useSessionNews(rows: readonly SessionRow[] | undefined, tell: (news: News) => void): void {
	const seen = useRef<Seen>(undefined);
	useEffect(() => {
		if (rows === undefined) return;
		const next = look(seen.current, rows);
		seen.current = next.seen;
		next.news.forEach(tell);
	}, [rows, tell]);
}

/** Tells each request that starts waiting for the person: a question, an approval. */
function useRequestNews(rows: readonly SessionRow[] | undefined, tell: (news: News) => void): void {
	const hold = useHeld(RequestInbox, {}, REVISION);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const { overlap } = useAction(held);
	const seen = useRef<Set<RequestId>>(undefined);
	// Read when an answer arrives, never a reason to ask again.
	const latest = useRef({ rows, tell });
	useEffect(() => {
		latest.current = { rows, tell };
	}, [rows, tell]);
	useEffect(() => {
		if (held === undefined || revision === undefined) return;
		let current = true;
		void overlap((ctx) => held.plain.actionablePage({ limit: LIMIT }, ctx)).then((reply) => {
			// After a failed read the next change asks again; the Inbox itself says what is wrong.
			if (!current || reply.kind !== "done") return;
			const before = seen.current;
			seen.current = new Set([...(before ?? []), ...reply.value.rows.map((row) => row.request)]);
			if (before === undefined) return;
			for (const { request, workspace, description } of reply.value.rows) {
				if (before.has(request)) continue;
				const name = latest.current.rows?.find((row) => row.row === workspace)?.name ?? description;
				latest.current.tell({ kind: "needs", session: workspace, name, key: `needs:${request}` });
			}
		});
		return () => {
			current = false;
		};
	}, [held, revision, overlap]);
}
