// Sharing on the server, on a stand-in machine: who may turn it on, what a door opens, when it ends.
import assert from "node:assert/strict";
import { request } from "node:http";
import { createServer } from "node:net";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, defineFacet, until } from "@earendil-works/pi-roam/v1";
import { PublicAddresses } from "@earendil-works/pi-roam/v1/server";
import { type KindServer, kindServer, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { SharingKind } from "../contract.ts";
import type { Machine } from "../machine.ts";
import { netbirdSharePlugin } from "../plugin.ts";
import { serveKind } from "../serve-kind.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let connected: boolean;
let port: number;
let k: KindServer<typeof SharingKind>;

const machine: Machine = {
	config: async () => ({ origin: "https://pi.example.com", port, interface: "test0" }),
	address: () => (connected ? "127.0.0.1" : undefined),
};

const opened = () => {
	const server = defineFacet((host) => serveKind(host, machine));
	return kindServer({ name: netbirdSharePlugin.name, root: ROOT, server }, SharingKind, context);
};

beforeEach(async () => {
	connected = true;
	port = await freePort();
	k = await opened();
});
afterEach(() => k.close());

it("opens a door for an Admin and takes the address away again", async () => {
	const ann = await k.person("Ann");
	const thing = await k.thingIn(k.pi);
	await k.role(k.pi, thing, { kind: "person", person: ann.person }, "admin");
	await k.holding(ann, k.pi, thing, async (ref, ctx) => {
		assert.equal(await status("/"), undefined);
		await ref.setVia!({ on: true, base: "https://pi.home.example", days: 7 }, ctx);
		await until(ref.via!, (on) => on, within("via", ctx));
		const made = (await k.host.registry(PublicAddresses, ctx)).value[0];
		assert.ok(made?.kind === "relay");
		assert.equal(made.base, "https://pi.home.example");
		const door = made.joinUrl;
		assert.match(door, /^https:\/\/pi\.example\.com\/s\/[A-Za-z0-9_-]{43}#$/);
		await until(ref.status!, (now) => now === "on", within("on", ctx));
		assert.equal(await status(new URL(door).pathname), 200);
		assert.equal(await status("/"), 404);
		await ref.setVia!({ on: false, base: "", days: 7 }, ctx);
		await until(ref.via!, (on) => !on, within("links as before", ctx));
		assert.equal(await status(new URL(door).pathname), 200, "links made stay good");
		await ref.stop!({}, ctx);
		await until(ref.status!, (now) => now === "off", within("off", ctx));
		assert.equal(ref.until!.value, 0);
		assert.equal(await status(new URL(door).pathname), undefined);
	});
});

it("refuses while NetBird is down, and days it doesn't offer", async () => {
	const ann = await k.person("Ann");
	const thing = await k.thingIn(k.pi);
	await k.role(k.pi, thing, { kind: "person", person: ann.person }, "admin");
	await k.holding(ann, k.pi, thing, async (ref, ctx) => {
		const base = "https://pi.home.example";
		await refused(ref.setVia!({ on: true, base, days: 365 }, ctx), "invalid");
		connected = false;
		await refused(ref.setVia!({ on: true, base, days: 7 }, ctx), "invalid", "netbirdDown");
		assert.equal(await status("/"), undefined);
	});
});

it("stays on for the days asked, and never ends sooner for a later link", async () => {
	const ann = await k.person("Ann");
	const thing = await k.thingIn(k.pi);
	await k.role(k.pi, thing, { kind: "person", person: ann.person }, "admin");
	await k.holding(ann, k.pi, thing, async (ref, ctx) => {
		const base = "https://pi.home.example";
		const day = 24 * 60 * 60 * 1000;
		await ref.setVia!({ on: true, base, days: 7 }, ctx);
		await until(ref.until!, (end) => end > Date.now() + 6 * day, within("a week", ctx));
		const end = ref.until!.value;
		await ref.setVia!({ on: true, base, days: 1 }, ctx);
		assert.equal(ref.until!.value, end);
	});
	assert.equal(await status("/"), 404);
	await k.close();
	assert.equal(await status("/"), undefined, "the plugin's end frees the port");
	k = await opened();
});

it("lets no one below Admin turn it on or off", async () => {
	for (const role of ["viewer", "participant", "editor"] as const) {
		const ann = await k.person(role);
		const thing = await k.thingIn(k.pi);
		await k.role(k.pi, thing, { kind: "person", person: ann.person }, role);
		await k.holding(ann, k.pi, thing, async (ref) => {
			assert.equal(ref.setVia, undefined, role);
			assert.equal(ref.stop, undefined, role);
		});
	}
});

/** The gate's status for `path`; `undefined` when nothing listens. */
function status(path: string): Promise<number | undefined> {
	return new Promise((done) => {
		const sent = request({ host: "127.0.0.1", port, path, agent: false }, (answer) => {
			answer.resume();
			done(answer.statusCode);
		});
		sent.on("error", () => done(undefined));
		sent.end();
	});
}

function freePort(): Promise<number> {
	return new Promise((done) => {
		const server = createServer();
		server.listen(0, "127.0.0.1", () => {
			const { port: free } = server.address() as { port: number };
			server.close(() => done(free));
		});
	});
}
