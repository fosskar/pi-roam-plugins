// The gate alone, before a stand-in Pi: who gets through, what never does, and what Pi is told.
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, it } from "node:test";
import { COOKIE, createGate, type Gate } from "../gate.ts";

const KEY = "k".repeat(43);
let pi: Server;
let gate: Gate;
let seen: IncomingMessage[];
const portOf = (server: Server) => (server.address() as AddressInfo).port;
const listening = (server: Server) => new Promise<void>((done) => server.listen(0, "127.0.0.1", done));

beforeEach(async () => {
	seen = [];
	pi = createServer((incoming, response) => {
		seen.push(incoming);
		let body = "";
		incoming.on("data", (part) => {
			body += part;
		});
		incoming.on("end", () => response.end(`pi:${body}`));
	});
	pi.on("upgrade", (incoming, socket) => {
		seen.push(incoming);
		socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n");
		socket.on("data", (part) => socket.write(`echo:${part}`));
		socket.on("error", () => {});
		socket.on("end", () => socket.end());
	});
	await listening(pi);
	gate = createGate({
		port: () => portOf(pi),
		knows: (key) => key === KEY,
		host: () => "pi.example.com",
		invitePath: "/_pi-roam/invite/",
		cookieSeconds: 60,
	});
	await listening(gate.server);
});
afterEach(async () => {
	await gate.close();
	pi.closeAllConnections();
	await new Promise((done) => pi.close(done));
});

/** One request with its path sent as written. */
function ask(path: string, headers: Record<string, string> = {}, body?: string) {
	return new Promise<{ status: number; headers: IncomingMessage["headers"]; body: string }>((done, fail) => {
		const method = body === undefined ? "GET" : "POST";
		const sent = request({ host: "127.0.0.1", port: portOf(gate.server), path, headers, method }, (answer) => {
			let text = "";
			answer.on("data", (part) => {
				text += part;
			});
			answer.on("end", () => done({ status: answer.statusCode!, headers: answer.headers, body: text }));
		});
		sent.on("error", fail);
		sent.end(body);
	});
}
const guest = { cookie: `other=1; ${COOKIE}=${KEY}` };

it("answers strangers 404 and tells Pi nothing", async () => {
	for (const path of ["/", "/_pi-roam/invite/", `/s/${"x".repeat(43)}`, "/s/", `/s/${KEY}/more`]) {
		const answer = await ask(path);
		assert.equal(answer.status, 404, path);
		assert.equal(answer.body, "");
	}
	assert.equal((await ask("/", { cookie: `${COOKIE}=wrong` })).status, 404);
	assert.equal(seen.length, 0);
});

it("lets a door link in, to the invite page, with a cookie scripts can't read", async () => {
	const answer = await ask(`/s/${KEY}`);
	assert.equal(answer.status, 200);
	// The page alone moves the token on: it runs as the browser would run it.
	const script = /<script>(.*)<\/script>/.exec(answer.body)![1]!;
	let to = "";
	const replace = (url: string) => {
		to = url;
	};
	new Function("location", script)({ hash: "#/i1.secret", replace });
	assert.equal(to, "/_pi-roam/invite/#i1.secret");
	const [cookie] = answer.headers["set-cookie"]!;
	assert.match(cookie!, /HttpOnly/);
	assert.match(cookie!, /Secure/);
	assert.equal(seen.length, 0);
});

it("passes a guest on, bodies too, without cookies or forwarding claims", async () => {
	const claims = {
		"x-forwarded-for": "127.0.0.1",
		forwarded: "for=127.0.0.1",
		"x-radius-admit": "a",
		"x-kept": "yes",
	};
	const answer = await ask("/w/1?a=b", { ...guest, ...claims }, "hello");
	assert.equal(answer.body, "pi:hello");
	const { headers, url } = seen[0]!;
	assert.equal(url, "/w/1?a=b");
	assert.equal(headers.host, "pi.example.com");
	assert.equal(headers["x-kept"], "yes");
	for (const name of ["cookie", ...Object.keys(claims).filter((each) => each !== "x-kept")])
		assert.equal(headers[name], undefined, name);
});

it("never passes on Pi's own sign-in, however it is written", async () => {
	for (const path of [
		"/_pi-roam/sign-in/owner/",
		"/_p4/sign-in/link/",
		"/_pi-roam/sign-in",
		"//_pi-roam/sign-in/owner/",
		"/_pi-roam//sign-in/owner/",
		"/_pi-roam/%73ign-in/owner/",
		"/_pi-roam/%2573ign-in/owner/",
		"/_pi-roam%2fsign-in/owner/",
		"/x/../_pi-roam/sign-in/owner/",
		"/_pi-roam/./sign-in/owner/",
		"/_PI-ROAM/sign-in/owner/",
		"/_pi-roam\\sign-in/owner/",
		"http://pi.example.com/_pi-roam/sign-in/owner/",
	])
		assert.equal((await ask(path, guest)).status, 404, path);
	assert.equal(seen.length, 0);
});

/** Asks for a WebSocket; answers the status and, once open, what came back for "hi". */
function socket(path: string, headers: Record<string, string>) {
	return new Promise<{ status: number; echoed?: string }>((done, fail) => {
		const sent = request({
			host: "127.0.0.1",
			port: portOf(gate.server),
			path,
			headers: { ...headers, connection: "Upgrade", upgrade: "websocket" },
		});
		sent.on("upgrade", (_answer, open) => {
			open.on("data", (part) => {
				open.destroy();
				done({ status: 101, echoed: String(part) });
			});
			open.write("hi");
		});
		sent.on("response", (answer) => {
			answer.resume();
			done({ status: answer.statusCode! });
		});
		sent.on("error", fail);
		sent.end();
	});
}

it("carries a guest's WebSocket and refuses a stranger's", async () => {
	assert.deepEqual(await socket("/live", guest), { status: 101, echoed: "echo:hi" });
	assert.equal(seen[0]!.headers.cookie, undefined);
	assert.deepEqual(await socket("/live", {}), { status: 404 });
	assert.deepEqual(await socket("/_pi-roam/sign-in/owner/", guest), { status: 404 });
	assert.equal(seen.length, 1);
});

it("cuts an open WebSocket when the gate closes", async () => {
	const ended = new Promise<void>((done, fail) => {
		const headers = { ...guest, connection: "Upgrade", upgrade: "websocket" };
		const sent = request({ host: "127.0.0.1", port: portOf(gate.server), path: "/live", headers });
		sent.on("upgrade", (_answer, open) => {
			open.on("error", () => {});
			open.on("close", () => done());
			void gate.close();
		});
		sent.on("error", fail);
		sent.end();
	});
	await ended;
	await listening(gate.server);
});
