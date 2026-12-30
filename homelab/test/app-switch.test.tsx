// The title bar's alert badge and app launcher: alert badge shows a count button while alerts need you, and app
// launcher opens a popover listing Home, Coding, Homelab (when accessible) and other listed apps.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type EpochMs,
	plugin,
	Translations,
} from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { HomeApp } from "@earendil-works/pi-roam/v1/home";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { appView, LayersIcon } from "@earendil-works/pi-roam/v1/web";
import { AlertBadge, AppLauncher } from "../app-switch.tsx";
import { type Alert, HomelabApp } from "../contract.ts";
import homelabWeb from "../web.tsx";

const alert = (id: string, machine: string): Alert => ({
	id,
	source: "grafana",
	name: `Machines disk full ${id}`,
	machine,
	summary: "",
	description: "",
	labels: [],
	startedAt: 1 as EpochMs,
	resolvedAt: 0 as EpochMs,
	times: 1,
});

let page: PageStandIns;
afterEach(() => page.close(context));

const start = async (alerts: readonly Alert[]) => {
	page = await pageStandIns(
		{
			tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Root", things: [] },
			builtIns: ["things", "preferences"],
		},
		context,
	);
	page.render(<AlertBadge alerts={alerts} />);
};

it("shows the badge and lists what needs you, each at its machine", async () => {
	await start([alert("a", "nixbox"), alert("b", "")]);
	const button = await page.screen.findByRole("button", { name: "2 alerts need you" });
	assert.equal(button.textContent, "2");
	await page.user.click(button);
	const hrefOf = async (name: RegExp) => (await page.screen.findByRole("link", { name })).getAttribute("href") ?? "";
	assert.ok((await hrefOf(/^Disk full a/)).includes("~machine/nixbox"));
	assert.ok((await hrefOf(/^Disk full b/)).includes("~alerts"));
	assert.ok((await hrefOf(/^All alerts/)).includes("~alerts"));
	assert.deepEqual(page.errors, []);
});

it("renders nothing while nothing needs you", async () => {
	await start([]);
	assert.equal(page.screen.queryByRole("button"), null);
	assert.deepEqual(page.errors, []);
});

const extraPlugin = plugin("test.extra");
const ExtraApp = extraPlugin.app("orchestrator");
const UnlistedApp = extraPlugin.app("hidden");
const extraMessages = extraPlugin.messages({ en: { orchestrator: "Orchestrator", hidden: "Hidden" } });
const extraWeb = defineFacet((_host, self) => {
	appView(self, {
		id: ExtraApp,
		title: extraMessages.message("orchestrator"),
		icon: LayersIcon,
		component: () => null,
	});
	appView(self, {
		id: UnlistedApp,
		title: extraMessages.message("hidden"),
		icon: LayersIcon,
		component: () => null,
		listed: false,
	});
	self.contribute(Translations, extraMessages.translations);
});

const startLauncher = async (options: { readonly address: string; readonly showHomelab: boolean }) => {
	page = await pageStandIns(
		{
			tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Root", things: [] },
			builtIns: ["things", "transcript", "mentions", "preferences", "home", "coding"],
			facets: [
				{ name: "fosskar.homelab", facet: homelabWeb },
				{ name: "test.extra", facet: extraWeb },
			],
			address: options.address,
		},
		context,
	);
	page.render(<AppLauncher showHomelab={options.showHomelab} />);
};

it("opens the app launcher popover with Home, Coding, Homelab and other listed apps, marking the current app", async () => {
	await startLauncher({ address: `/?app=${HomelabApp}`, showHomelab: true });
	const trigger = await page.screen.findByRole("button", { name: "Switch app" });
	await page.user.click(trigger);

	const home = await page.screen.findByRole("link", { name: "Home" });
	const coding = await page.screen.findByRole("link", { name: "Coding" });
	const homelab = await page.screen.findByRole("link", { name: "Homelab" });
	const orchestrator = await page.screen.findByRole("link", { name: "Orchestrator" });

	assert.ok((home.getAttribute("href") ?? "").includes(HomeApp));
	assert.ok((coding.getAttribute("href") ?? "").includes(CodingApp));
	assert.ok((homelab.getAttribute("href") ?? "").includes(HomelabApp));
	assert.ok((orchestrator.getAttribute("href") ?? "").includes(ExtraApp));
	assert.equal(page.screen.queryByRole("link", { name: "Hidden" }), null);

	// No duplicate entries for Home, Coding or Homelab.
	assert.equal(page.screen.getAllByRole("link", { name: "Home" }).length, 1);
	assert.equal(page.screen.getAllByRole("link", { name: "Coding" }).length, 1);
	assert.equal(page.screen.getAllByRole("link", { name: "Homelab" }).length, 1);

	// Current app is marked with aria-current="page".
	assert.equal(homelab.getAttribute("aria-current"), "page");
	assert.equal(home.getAttribute("aria-current"), null);
	assert.equal(coding.getAttribute("aria-current"), null);
	assert.equal(orchestrator.getAttribute("aria-current"), null);
	assert.deepEqual(page.errors, []);
});

it("omits Homelab when the reader has no fleet access and marks Home as current on Home", async () => {
	await startLauncher({ address: `/?app=${HomeApp}`, showHomelab: false });
	await page.user.click(await page.screen.findByRole("button", { name: "Switch app" }));

	const home = await page.screen.findByRole("link", { name: "Home" });
	assert.equal(home.getAttribute("aria-current"), "page");
	assert.equal(page.screen.queryByRole("link", { name: "Homelab" }), null);
	assert.deepEqual(page.errors, []);
});
