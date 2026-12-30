// What counts as news in the sessions.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { look, type SessionRow } from "../news.ts";

const row = (name: string, change: object = {}): SessionRow =>
	({
		row: name as WorkspaceId,
		name,
		attention: "none",
		summary: {},
		marks: {},
		touchedAt: 10,
		...change,
	}) as SessionRow;
const answered = (answeredAt: number, change: object = {}) =>
	row("a", { summary: { answeredAt }, touchedAt: answeredAt, ...change });
const kinds = (...looks: (readonly SessionRow[])[]) => {
	let seen: Parameters<typeof look>[0];
	return looks.map((rows) => {
		const next = look(seen, rows);
		seen = next.seen;
		return next.news.map((each) => each.kind);
	});
};

it("says nothing of what was there at the first look", () => {
	assert.deepEqual(kinds([answered(10), row("b", { attention: "failed" })]), [[]]);
});

it("tells a finished run once, when the work ends", () => {
	const working = answered(20, { attention: "working" });
	assert.deepEqual(kinds([answered(10)], [working], [answered(20)], [answered(20)]), [[], [], ["done"], []]);
});

it("tells a run that was under way at the first look", () => {
	assert.deepEqual(kinds([row("a", { attention: "working" })], [answered(20)]), [[], ["done"]]);
});

it("leaves out an answer already read elsewhere", () => {
	assert.deepEqual(kinds([answered(10)], [answered(20, { marks: { "pi.sessions.read-at": 20 } })]), [[], []]);
});

it("tells each failure once, again after new work", () => {
	const failed = row("a", { attention: "failed" });
	const working = row("a", { attention: "working" });
	assert.deepEqual(kinds([row("a")], [failed], [failed], [working], [failed]), [[], ["failed"], [], [], ["failed"]]);
});

it("tells a new session's answer, not an old session entering the list", () => {
	const old = row("old", { summary: { answeredAt: 5 }, touchedAt: 5 });
	const fresh = row("new", { summary: { answeredAt: 30 }, touchedAt: 30 });
	assert.deepEqual(kinds([answered(10)], [answered(10), old], [answered(10), old, fresh]), [[], [], ["done"]]);
});
