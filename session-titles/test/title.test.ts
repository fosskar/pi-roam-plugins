// What becomes a title, and a session named on a real server by the test model.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { firstWords, titleIn } from "../title.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const MESSAGE = "please look at why the certificate on the mail host is not renewed any more";

it("keeps a plain title of the model's answer", () => {
	assert.equal(titleIn('"Fix mail certificate renewal."\n'), "Fix mail certificate renewal");
	assert.equal(titleIn("\n**Title: Mail renewal**"), "Mail renewal");
	assert.equal(titleIn("Why is CI slow?"), "Why is CI slow?");
	assert.equal(titleIn(" "), undefined);
	assert.equal(titleIn("Sure, I can help with that. ".repeat(5)), undefined);
});

it("names a session as Pi does from its first message", () => {
	assert.equal(firstWords(" a\n b\t"), "a b");
	assert.equal(firstWords("x".repeat(120)).length, 100);
});

let t: TestServer | undefined;
let folder: string | undefined;
afterEach(async () => {
	await t?.close(context);
	if (folder !== undefined) await rm(folder, { recursive: true, force: true });
	t = undefined;
	folder = undefined;
});

/** Sends `MESSAGE` to a new session named `name`; its name once `done` says so. */
async function nameAfter(input: { name: string; standIn: boolean; answer: string }, done: (name: string) => boolean) {
	folder = await mkdtemp(join(tmpdir(), "session-titles-"));
	// The plugin alone: its node_modules hold Pi Roam's own plugins, which a server refuses inside another.
	const plugin = join(folder, "session-titles");
	await mkdir(plugin);
	for (const file of ["plugin.json", "plugin.ts", "title.ts", "worker.ts"])
		await cp(join(ROOT, file), join(plugin, file));
	const server = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	t = server;
	const owner = await machineOwner(server, context);
	const by = { kind: "person", person: owner.person } as const;
	const asServer = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => server.host.root(fn, context);
	const home = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const at = { workspace: await things.pi({}, ctx), name: "Home", input: { folder: ids.folder(folder!) }, by };
		return (await makeWorkspace(things, Project, at, ctx)).workspace;
	});
	const provider = await testModelProvider(server, { workspace: home, by: owner, script: [input.answer] }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	const workspace = await asServer(async (ctx) => {
		const made = { model, ...(input.standIn ? { nameFromFirstMessage: true } : {}) };
		const things = await ctx.get(Things, {});
		return (
			await makeWorkspace(things, SessionWorkspace, { workspace: home, name: input.name, input: made, by }, ctx)
		).workspace;
	});
	const session = sessionOf(workspace);
	return (await server.client(owner, context)).root(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace, kind: AgentKind.name, from: "" });
		const [row] = (await until(list.list, (now) => now.rows.length > 0, within("the agent", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace, thing: idOf(AgentKind, row!)! });
		const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
		const feed = await ctx.get(AgentConversation, { session, conversation: main });
		await withTicks(feed, "send")!.submit({ parts: [MESSAGE], whenBusy: "steer", requestId: uuidv7() }, ctx);
		const place = await ctx.get(Workspace, { workspace });
		const seen: string[] = [];
		await until(
			place.info,
			({ name }) => {
				if (seen.at(-1) !== name) seen.push(name);
				return done(name);
			},
			within("the name", ctx),
		);
		// Time for a rename that must not come.
		await new Promise((resolve) => setTimeout(resolve, 1500));
		return place.info.value.name;
	}, context);
}

it("names a new session with the model's title", async () => {
	const name = await nameAfter(
		{ name: "Session", standIn: true, answer: "Fix mail renewal" },
		(now) => now === "Fix mail renewal",
	);
	assert.equal(name, "Fix mail renewal");
});

it("keeps the first words where the model gives no title", async () => {
	const name = await nameAfter(
		{ name: "Session", standIn: true, answer: "word ".repeat(40) },
		(now) => now === MESSAGE,
	);
	assert.equal(name, MESSAGE);
});

it("keeps a name someone chose", async () => {
	const name = await nameAfter({ name: "My mail work", standIn: false, answer: "Fix mail renewal" }, () => true);
	assert.equal(name, "My mail work");
});
