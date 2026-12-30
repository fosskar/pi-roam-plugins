// The settings switch asks the browser; the watch notifies only while the page is not looked at.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { NotificationSettings } from "../settings.tsx";

let page: PageStandIns;
let shown: string[];
let answer: NotificationPermission;

class FakeNotification {
	static permission: NotificationPermission = "default";
	static async requestPermission() {
		FakeNotification.permission = answer;
		return answer;
	}
	constructor(title: string) {
		shown.push(title);
	}
	close() {}
}

beforeEach(async () => {
	shown = [];
	FakeNotification.permission = "default";
	page = await pageStandIns(
		{
			tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Root", things: [] },
			builtIns: ["things", "preferences"],
		},
		context,
	);
	Object.defineProperty(window, "Notification", { configurable: true, value: FakeNotification });
	Object.defineProperty(globalThis, "Notification", { configurable: true, value: FakeNotification });
	Object.defineProperty(window, "isSecureContext", { configurable: true, value: true });
	page.render(<NotificationSettings />);
});
afterEach(() => page.close(context));

it("turns on once the browser allows it, and sends a test", async () => {
	answer = "granted";
	await page.user.click(await page.screen.findByRole("switch"));
	await page.user.click(await page.screen.findByRole("button", { name: "Send a test" }));
	assert.deepEqual(shown, ["Notifications"]);
	assert.deepEqual(page.errors, []);
});

it("stays off and says why when the browser refuses", async () => {
	answer = "denied";
	await page.user.click(await page.screen.findByRole("switch"));
	assert.ok(await page.screen.findByText(/blocks notifications/));
	assert.equal(page.screen.queryByRole("button", { name: "Send a test" }), null);
});
