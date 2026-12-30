// How the sidebar sorts sessions: by project, and in each what needs the reader first. Plain data, no page code.
import type { SelectionRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { markOf } from "@earendil-works/pi-roam/v1/web/sessions";

export type SessionRow = SelectionRow<WorkspaceId>;

/** What a session is at for its reader, the most urgent first. */
export const STATES = ["needs", "failed", "done", "working", "idle"] as const;
export type State = (typeof STATES)[number];

/** Pi's own pin, which a row's menu sets. */
const PINNED = "pi.coding.pinned";

export function stateOf(
	row: Pick<SessionRow, "attention" | "summary" | "marks">,
	session: WorkspaceId,
	asks: ReadonlySet<WorkspaceId>,
): State {
	if (asks.has(session)) return "needs";
	const status = markOf(row);
	return status === "unread" ? "done" : status;
}

/** A project's sessions: the live ones by state, then the idle ones, each in the rows' order (the newest first). */
export type ProjectSessions = {
	readonly live: readonly SessionRow[];
	readonly idle: readonly SessionRow[];
	/** The most urgent state among them. */
	readonly state: State;
};

/**
 * The rows whose name holds every word of `text`, by the place they are in. `pinsApart`: pinned ones show elsewhere, so
 * they are left out unless they need the reader.
 */
export function byProject(
	rows: readonly SessionRow[],
	asks: ReadonlySet<WorkspaceId>,
	text: string,
	pinsApart: boolean,
): ReadonlyMap<WorkspaceId, ProjectSessions> {
	const words = text.toLocaleLowerCase().split(/\s+/).filter(Boolean);
	const places = new Map<WorkspaceId, Record<State, SessionRow[]>>();
	for (const row of rows) {
		const name = row.name.toLocaleLowerCase();
		if (!words.every((word) => name.includes(word))) continue;
		const state = stateOf(row, row.row, asks);
		if (pinsApart && row.marks[PINNED] === true && state !== "needs" && state !== "failed") continue;
		let states = places.get(row.parent);
		if (states === undefined) {
			states = { needs: [], failed: [], done: [], working: [], idle: [] };
			places.set(row.parent, states);
		}
		states[state].push(row);
	}
	return new Map(
		[...places].map(([place, { idle, ...live }]) => [
			place,
			{
				live: [...live.needs, ...live.failed, ...live.done, ...live.working],
				idle,
				state: STATES.find((state) => state === "idle" || live[state].length > 0) ?? "idle",
			},
		]),
	);
}
