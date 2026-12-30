// The sessions with a request waiting for the reader, read from their Inbox: read again at each change of it.
import { RequestInbox, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";

const REVISION = ["revision"] as const;
/** As many as the sidebar marks; the Inbox lists them all. */
const LIMIT = 50;

export function useAsks(): ReadonlySet<WorkspaceId> {
	const hold = useHeld(RequestInbox, {}, REVISION);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const { overlap } = useAction(held);
	const [asks, setAsks] = useState<ReadonlySet<WorkspaceId>>(NONE);
	useEffect(() => {
		if (held === undefined || revision === undefined) return;
		let current = true;
		void overlap((ctx) => held.plain.actionablePage({ limit: LIMIT }, ctx)).then((reply) => {
			// A failed read keeps what was known: the Inbox itself says what is wrong.
			if (current && reply.kind === "done") setAsks(new Set(reply.value.rows.map((row) => row.workspace)));
		});
		return () => {
			current = false;
		};
	}, [held, revision, overlap]);
	return asks;
}

const NONE: ReadonlySet<WorkspaceId> = new Set();
