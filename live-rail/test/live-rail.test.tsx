// How sessions sort in the sidebar, and the projects' colours.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { byProject, type SessionRow } from "../groups.ts";
import { huesOf } from "../rows.tsx";

const at = (name: string) => name as WorkspaceId;
const PIN = { "pi.coding.pinned": true };
const row = (name: string, parent: string, change: Partial<SessionRow> = {}): SessionRow =>
	({
		row: at(name),
		parent: at(parent),
		name,
		attention: "none",
		summary: {},
		marks: {},
		touchedAt: 1,
		...change,
	}) as SessionRow;

const ROWS = [
	row("idle", "a"),
	row("working", "a", { attention: "working" }),
	row("done", "a", { summary: { answeredAt: 2 }, marks: { "pi.sessions.read-at": 1 } }),
	row("failed", "a", { attention: "failed" }),
	row("asks", "a", { attention: "working" }),
	row("pinned", "b", { marks: PIN }),
	row("pinned asks", "b", { marks: PIN }),
];
const ASKS = new Set([at("asks"), at("pinned asks")]);
const names = (rows: readonly SessionRow[] | undefined) => rows?.map((each) => each.name);

it("sorts a project's sessions by what they need, idle ones apart", () => {
	const a = byProject(ROWS, ASKS, "", true).get(at("a"));
	assert.deepEqual(names(a?.live), ["asks", "failed", "done", "working"]);
	assert.deepEqual(names(a?.idle), ["idle"]);
	assert.equal(a?.state, "needs");
});

it("leaves pinned sessions to the pins unless they need the reader or are filtered", () => {
	assert.deepEqual(names(byProject(ROWS, ASKS, "", true).get(at("b"))?.idle), []);
	assert.deepEqual(names(byProject(ROWS, ASKS, "", true).get(at("b"))?.live), ["pinned asks"]);
	assert.deepEqual(names(byProject(ROWS, ASKS, "", false).get(at("b"))?.idle), ["pinned"]);
});

it("finds every word, in any order", () => {
	const found = byProject(ROWS, ASKS, "ASKS pin", false);
	assert.deepEqual([...found.keys()], ["b"]);
	assert.deepEqual(names(found.get(at("b"))?.live), ["pinned asks"]);
});

it("keeps every project's colour when one is added", () => {
	const before = huesOf([at("2"), at("1")], []);
	const after = huesOf([at("3"), at("2"), at("1")], [at("2")]);
	assert.equal(after.get(at("1")), before.get(at("1")));
	assert.equal(after.get(at("2")), before.get(at("2")));
	assert.notEqual(after.get(at("3")), after.get(at("2")));
});
