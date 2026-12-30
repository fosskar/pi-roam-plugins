// The gate: the only thing NetBird exposes. A door link (`/s/<key>#/<invite token>`) sets the key as a cookie and its
// page leads on to Pi's invite page; what is after `#` stays in the browser, so the invite's secret reaches neither the
// proxy's logs nor the gate. Every request without a known key is a bare 404. Pi's own sign-in routes (owner and device links) are
// never passed on: guests join by invite only, and Pi decides what they may do.
import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, request, type Server, type ServerResponse } from "node:http";
import type { Duplex } from "node:stream";

export const COOKIE = "__Host-pi_share";
const DOOR = /^\/s\/([A-Za-z0-9_-]{43})$/;
const SIGN_IN = /^\/+(_pi-roam|_p4)\/+sign-in(\/|$)/i;
/** Headers of one hop, never passed on. */
const HOP = new Set(["connection", "keep-alive", "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade"]);

export type GateParts = {
	/** Pi's port on loopback; `undefined` while it doesn't listen. */
	readonly port: () => number | undefined;
	/** Whether `key` is a door's, still valid. */
	readonly knows: (key: string) => boolean;
	/** The public host name now, sent to Pi as `Host`. */
	readonly host: () => string;
	readonly invitePath: string;
	/** How long the cookie lasts, in seconds. */
	readonly cookieSeconds: number;
};

/** The gate: its server, not listening yet, and `close`, which cuts every guest off at once. */
export type Gate = { readonly server: Server; readonly close: () => Promise<void> };

export function createGate(parts: GateParts): Gate {
	// Upgraded sockets are no longer the server's: closed by hand.
	const sockets = new Set<Duplex>();
	const page = doorPage(parts.invitePath);
	const server = createServer((incoming, response) => {
		const door = DOOR.exec(pathOf(incoming.url) ?? "");
		if (door !== null && (incoming.method === "GET" || incoming.method === "HEAD")) {
			if (!parts.knows(door[1]!)) return notFound(response);
			response.writeHead(200, {
				"content-type": "text/html; charset=utf-8",
				"content-security-policy": page.policy,
				"set-cookie": `${COOKIE}=${door[1]}; Path=/; Max-Age=${parts.cookieSeconds}; Secure; HttpOnly; SameSite=Lax`,
				"cache-control": "no-store",
				"referrer-policy": "no-referrer",
			});
			response.end(page.html);
			return;
		}
		const port = admitted(parts, incoming);
		if (port === undefined) return notFound(response);
		const upstream = request(
			{
				host: "127.0.0.1",
				port,
				method: incoming.method,
				path: incoming.url,
				headers: passed(incoming, parts.host()),
				setHost: false,
			},
			(answer) => {
				response.writeHead(answer.statusCode ?? 502, answer.statusMessage, withoutHop(answer.rawHeaders));
				answer.pipe(response);
				answer.on("error", () => response.destroy());
			},
		);
		upstream.on("error", () => {
			if (response.headersSent) response.destroy();
			else response.writeHead(502).end();
		});
		response.on("close", () => upstream.destroy());
		incoming.pipe(upstream);
	});
	server.on("upgrade", (incoming, socket, head) => {
		sockets.add(socket);
		socket.on("close", () => sockets.delete(socket));
		socket.on("error", () => socket.destroy());
		const port = admitted(parts, incoming);
		if (port === undefined || incoming.headers.upgrade?.toLowerCase() !== "websocket") {
			socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
			return;
		}
		upgrade(parts, port, incoming, socket, head);
	});
	return {
		server,
		close: () =>
			new Promise((done) => {
				server.close(() => done());
				server.closeAllConnections();
				for (const socket of sockets) socket.destroy();
			}),
	};
}

/** The door's page: on to the invite page at `invitePath` with the token, which Pi puts after a `/`. */
function doorPage(invitePath: string): { readonly html: string; readonly policy: string } {
	const script = `location.replace(${JSON.stringify(`${invitePath}#`)} + location.hash.replace(/^#\\/?/, ""))`;
	const hash = createHash("sha256").update(script).digest("base64");
	return {
		html: `<!doctype html><title>Pi</title><script>${script}</script>`,
		policy: `default-src 'none'; script-src 'sha256-${hash}'; frame-ancestors 'none'; base-uri 'none'`,
	};
}

/** Pi's port when `incoming` carries a known key and asks for nothing kept from guests. */
function admitted(parts: GateParts, incoming: IncomingMessage): number | undefined {
	const path = pathOf(incoming.url);
	if (path === undefined || SIGN_IN.test(path)) return undefined;
	const key = cookieOf(incoming.headers.cookie);
	return key !== undefined && parts.knows(key) ? parts.port() : undefined;
}

/** The decoded, normalized path of request target `url`; `undefined` when it is no plain path. */
function pathOf(url: string | undefined): string | undefined {
	if (url === undefined || !url.startsWith("/")) return undefined;
	try {
		const decoded = decodeURIComponent(url.split("?", 1)[0]!);
		// Still encoded, or a form that could mean another path to Pi than it does here.
		if (/%[0-9a-f]{2}|\\|\/\/|\/\.{1,2}(\/|$)/i.test(decoded)) return undefined;
		return decoded;
	} catch {
		return undefined;
	}
}

function cookieOf(header: string | undefined): string | undefined {
	for (const part of header?.split(";") ?? []) {
		const at = part.indexOf("=");
		if (part.slice(0, at).trim() === COOKIE) return part.slice(at + 1).trim();
	}
	return undefined;
}

/** `incoming`'s headers for Pi: without the hop's own, the cookies (Pi uses none) and any forwarding claims. */
function passed(incoming: IncomingMessage, host: string): string[] {
	const headers = ["host", host];
	for (const [name, value] of pairs(incoming.rawHeaders)) {
		const lower = name.toLowerCase();
		if (HOP.has(lower) || lower === "host" || lower === "cookie" || lower === "forwarded") continue;
		if (lower.startsWith("x-forwarded-") || lower.startsWith("x-radius-") || lower === "x-real-ip") continue;
		headers.push(name, value);
	}
	// A body of unknown length keeps its framing.
	if (incoming.headers["transfer-encoding"] !== undefined) headers.push("transfer-encoding", "chunked");
	return headers;
}

function withoutHop(raw: readonly string[]): string[] {
	return pairs(raw).flatMap(([name, value]) => (HOP.has(name.toLowerCase()) ? [] : [name, value]));
}

function pairs(raw: readonly string[]): [string, string][] {
	const all: [string, string][] = [];
	for (let i = 0; i + 1 < raw.length; i += 2) all.push([raw[i]!, raw[i + 1]!]);
	return all;
}

/** Joins a guest's WebSocket to Pi's. */
function upgrade(parts: GateParts, port: number, incoming: IncomingMessage, socket: Duplex, head: Buffer): void {
	const upstream = request({
		host: "127.0.0.1",
		port,
		path: incoming.url,
		headers: [...passed(incoming, parts.host()), "connection", "Upgrade", "upgrade", "websocket"],
		setHost: false,
	});
	upstream.on("upgrade", (answer, pi, first) => {
		const lines = pairs(answer.rawHeaders).map(([name, value]) => `${name}: ${value}`);
		socket.write(`HTTP/1.1 101 Switching Protocols\r\n${lines.join("\r\n")}\r\n\r\n`);
		if (first.length > 0) socket.write(first);
		if (head.length > 0) pi.write(head);
		pi.on("error", () => socket.destroy());
		pi.on("close", () => socket.destroy());
		// Neither side keeps a half-open connection: a WebSocket has no use for one.
		socket.on("end", () => pi.destroy());
		pi.on("end", () => socket.end());
		socket.on("close", () => pi.destroy());
		pi.pipe(socket);
		socket.pipe(pi);
	});
	// Pi refused the upgrade.
	upstream.on("response", (answer) => {
		answer.resume();
		socket.end(`HTTP/1.1 ${answer.statusCode ?? 502} Refused\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
	});
	upstream.on("error", () => socket.destroy());
	socket.on("close", () => upstream.destroy());
	upstream.end();
}

function notFound(response: ServerResponse): void {
	response.writeHead(404, { "cache-control": "no-store" }).end();
}
