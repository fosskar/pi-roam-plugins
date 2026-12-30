// Via NetBird in Pi's own invite sheet, on page stand-ins: the switch, Pi's Create link, and off again afterwards.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { Invite } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { SharingKind } from "../contract.ts";
import web from "../web.tsx";

const pi = ids.workspace("pi");
const sharing = ids.thing("s1", SharingKind);
let page: PageStandIns;
let asked: { on: boolean; base: string; days: number }[];

beforeEach(async () => {
	asked = [];
	const status = standInValue<"off" | "on" | "waiting" | "unavailable">("off");
	const origin = standInValue("https://pi.example.com");
	const until = standInValue(0);
	const via = standInValue<boolean>(false);
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: sharing, kind: SharingKind.name, name: "Share via NetBird", ticks: ["read", "edit"] }],
			},
			serve: [
				standIn(SharingKind, ({ self }) => ({
					status: () => status.watch(self),
					origin: () => origin.watch(self),
					until: () => until.watch(self),
					via: () => via.watch(self),
					setVia: async (args) => {
						asked.push(args);
						via.set(args.on);
						return {};
					},
					stop: async () => ({}),
				})),
			],
			answers: (call) =>
				call.method === "invite" ? { url: "https://pi.example.com/s/key#/i1.secret", invite: "i1" } : undefined,
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [{ name: "fosskar.netbird-share", facet: web }],
		},
		context,
	);
	page.render(<Invite workspace={pi} onClose={() => {}} />);
});
afterEach(() => page.close(context));

it("turns on for one link, made by Pi's own button", async () => {
	await page.user.click(await page.screen.findByRole("switch", { name: /Via NetBird/ }));
	await waitFor(() => assert.equal(asked.length, 1));
	assert.deepEqual(asked[0], { on: true, base: location.origin, days: 7 });
	await waitFor(() => assert.ok(page.screen.queryByText(/The link will be public/) !== null));
	await page.user.click(await page.screen.findByRole("button", { name: "Create link" }));
	await waitFor(() => {
		const url = document.querySelector<HTMLInputElement>("[data-things-invite-url]")?.value;
		assert.equal(url, "https://pi.example.com/s/key#/i1.secret");
	});
	await waitFor(() => assert.equal(asked[1]?.on, false));
	assert.deepEqual(page.errors, []);
});

it("shows nothing to someone who may only read", async () => {
	await page.screen.findByRole("switch", { name: /Via NetBird/ });
	page.behavior.setTicks(sharing, ["read"]);
	await waitFor(() => assert.ok(page.screen.queryByRole("switch", { name: /Via NetBird/ }) === null));
});
