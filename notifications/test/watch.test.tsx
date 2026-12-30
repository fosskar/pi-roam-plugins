// The watch over a live list and Inbox: notifies in the background, stays quiet while the page has the focus.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import {
	constant,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	RequestInbox,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { slotOf, useHost } from "@earendil-works/pi-roam/v1/web";
import { WatchedSessions } from "../contract.ts";
import { Enabled, NotificationsHold } from "../watch.tsx";

const pi = ids.workspace("pi");
const session = ids.workspace("s1");
type Shown = { title: string; body: string | undefined; onclick?: () => void };

let page: PageStandIns;
afterEach(() => page.close(context));

function TurnOn() {
	const host = useHost();
	return (
		<button onClick={() => slotOf(host, Enabled).set(true)} type="button">
			on
		</button>
	);
}

const request = (id: string, workspace: WorkspaceId) => ({
	request: id,
	type: "test.ask",
	workspace,
	place: "Fix the bug",
	asker: "Pi",
	why: "",
	input: null,
	description: "Which way?",
	rule: { kind: "first" },
	atLeast: "viewer",
	raisedAt: 1,
	expiresAt: 9e12,
	eligible: 1,
	answered: 0,
	outcome: null,
	available: true,
	youAnswered: false,
});

async function start(focused: boolean) {
	const shown: Shown[] = [];
	const revision = standInValue<string>("1");
	let requests: unknown[] = [];
	page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner: true },
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [],
				children: [
					{
						workspace: session,
						kind: SessionWorkspace.name,
						name: "Fix the bug",
						facts: { touchedAt: 1 as EpochMs },
					},
				],
			},
			selections: [{ selection: WatchedSessions, workspace: pi, rows: [session] }],
			builtIns: ["things", "preferences"],
			serve: [
				{
					serve: (host) =>
						host.serve(
							RequestInbox,
							(_params, _principal, _admitted, self) =>
								({
									revision: revision.watch(self),
									count: async () => requests.length,
									page: async () => ({ rows: [] }),
									actionablePage: async () => ({ rows: requests }),
								}) as never,
							{ admit: () => constant({ kind: "allow", value: {} }) as never },
						),
				},
			],
		},
		context,
	);
	class FakeNotification {
		static permission = "granted";
		onclick?: () => void;
		constructor(title: string, { body }: NotificationOptions) {
			const self = this;
			shown.push({
				title,
				body,
				get onclick() {
					return self.onclick;
				},
			});
		}
		close() {}
	}
	for (const at of [window, globalThis])
		Object.defineProperty(at, "Notification", { configurable: true, value: FakeNotification });
	Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
	document.hasFocus = () => focused;
	window.focus = () => {};
	page.render(
		<>
			<TurnOn />
			<NotificationsHold />
		</>,
	);
	await page.user.click(await page.screen.findByRole("button", { name: "on" }));
	await settle();
	const finish = () =>
		page.behavior.setFacts(session, { touchedAt: 20 as EpochMs, attention: "none", summary: { answeredAt: 20 } });
	const ask = () => {
		requests = [request("r1", session)];
		revision.set("2");
	};
	return { shown, finish, ask };
}

const settle = () => new Promise((done) => setTimeout(done, 300));

it("notifies of a finished session and a request; a press opens the session", async () => {
	const { shown, finish, ask } = await start(false);
	assert.equal(shown.length, 0);
	finish();
	await settle();
	assert.deepEqual(
		shown.map(({ title, body }) => [title, body]),
		[["Fix the bug", "Finished"]],
	);
	ask();
	await settle();
	assert.deepEqual([shown[1]?.title, shown[1]?.body], ["Fix the bug", "Needs you"]);
	const moves = page.log.moves.length;
	shown[0]?.onclick?.();
	await settle();
	assert.ok(JSON.stringify(page.log.moves.slice(moves)).includes(session));
	assert.deepEqual(page.errors, []);
});

it("stays quiet while the person looks at the page", async () => {
	const { shown, finish, ask } = await start(true);
	finish();
	ask();
	await settle();
	assert.equal(shown.length, 0);
});
