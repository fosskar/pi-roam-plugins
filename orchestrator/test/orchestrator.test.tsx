import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { Orchestrator } from "../app.tsx";

let page: PageStandIns;
afterEach(() => page.close(context));

it("lists projects and opens one", async () => {
	page = await pageStandIns(
		{
			tree: {
				workspace: ids.workspace("pi"),
				kind: ids.kind("pi.things.pi"),
				name: "Global",
				things: [],
				children: [
					{
						workspace: ids.workspace("nixfiles"),
						kind: Project.name,
						name: "nixfiles",
						things: [],
					},
				],
			},
			builtIns: ["things", "preferences"],
		},
		context,
	);
	page.render(<Orchestrator />);
	const btn = await page.screen.findByRole("button", { name: /nixfiles/ });
	assert.equal(page.screen.queryByRole("button", { name: "+ New project" }), null);
	await page.user.click(btn);
	await page.screen.findByRole("button", { name: /nixfiles/ });
	await page.screen.findByRole("button", { name: "Start orchestrator" });
	assert.deepEqual(page.errors, []);
});

it("opens the built-in new project sheet from + New project", async () => {
	page = await pageStandIns(
		{
			tree: {
				workspace: ids.workspace("pi"),
				kind: ids.kind("pi.things.pi"),
				name: "Global",
				makes: [Project.name],
				things: [],
				children: [],
			},
			workspaceKinds: [Project],
			builtIns: ["things", "preferences", "coding"],
		},
		context,
	);
	page.render(<Orchestrator />);
	const newBtn = await page.screen.findByRole("button", { name: "+ New project" });
	await page.user.click(newBtn);
	await page.screen.findByRole("dialog");
	assert.ok(document.querySelector("[data-things-add-thing]") !== null);
	assert.ok(document.querySelector("[data-coding-project-make]") !== null);
	await page.user.click(page.screen.getByRole("button", { name: "Close" }));
	assert.equal(page.screen.queryByRole("dialog"), null);
	assert.deepEqual(page.errors, []);
});
