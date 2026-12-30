// What is new in the sessions since the last look. Plain data, no page code.
import type { SelectionRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ReadAt } from "@earendil-works/pi-roam/v1/sessions";

export type SessionRow = Pick<
	SelectionRow<WorkspaceId>,
	"row" | "name" | "attention" | "summary" | "marks" | "touchedAt"
>;

/** `key` names the event, so two tabs telling the same one show it once. */
export type News = {
	readonly kind: "needs" | "done" | "failed";
	readonly session: WorkspaceId;
	readonly name: string;
	readonly key: string;
};

type Known = { readonly answeredAt: number; readonly failed: boolean };

/** What was seen of the sessions; `newest` is by the server's clock. */
export type Seen = { readonly sessions: ReadonlyMap<WorkspaceId, Known>; readonly newest: number };

/** `seen` with `rows`, and what they tell; the first look (`seen` undefined) tells nothing. */
export function look(seen: Seen | undefined, rows: readonly SessionRow[]): { seen: Seen; news: readonly News[] } {
	const sessions = new Map(seen?.sessions);
	const news: News[] = [];
	let newest = seen?.newest ?? 0;
	for (const row of rows) {
		newest = Math.max(newest, row.touchedAt);
		const answeredAt = numberOr0(row.summary?.answeredAt);
		const failed = row.attention === "failed";
		const known = sessions.get(row.row);
		// At work: an answer before more work is told once the work ends.
		if (row.attention === "working") {
			sessions.set(row.row, { answeredAt: known?.answeredAt ?? 0, failed: false });
			continue;
		}
		sessions.set(row.row, { answeredAt, failed });
		if (seen === undefined) continue;
		// An old session that only now came into the list has no news.
		if (known === undefined && row.touchedAt <= seen.newest) continue;
		const { row: session, name } = row;
		if (failed) {
			if (known?.failed !== true) news.push({ kind: "failed", session, name, key: `failed:${row.touchedAt}` });
		} else if (answeredAt > (known?.answeredAt ?? 0) && answeredAt > numberOr0(row.marks[ReadAt.name])) {
			news.push({ kind: "done", session, name, key: `done:${answeredAt}` });
		}
	}
	return { seen: { sessions, newest }, news };
}

const numberOr0 = (value: unknown) => (typeof value === "number" ? value : 0);
