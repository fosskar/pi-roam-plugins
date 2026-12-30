// The devices: things with a web page of their own (remote consoles, the printer). nixfiles' inventory names them but not
// their pages, so those are in `config.ts`; whether one answers is a connection to its port, opened and closed again.
import { connect } from "node:net";
import { DEVICES } from "./config.ts";
import type { Metrics } from "./sources.ts";

const ANSWER_MS = 4_000;

/** Whether something listens at `url`'s host and port. */
async function answers(url: string, signal: AbortSignal): Promise<boolean> {
	if (signal.aborted) return false;
	const { hostname, port, protocol } = new URL(url);
	return new Promise((resolve) => {
		const socket = connect({ host: hostname, port: Number(port) || (protocol === "https:" ? 443 : 80) });
		const end = (answered: boolean) => {
			clearTimeout(timer);
			signal.removeEventListener("abort", stopped);
			socket.destroy();
			resolve(answered);
		};
		const stopped = () => end(false);
		const timer = setTimeout(stopped, ANSWER_MS);
		signal.addEventListener("abort", stopped, { once: true });
		socket.once("connect", () => end(true));
		socket.once("error", stopped);
	});
}

/** The devices this Pi can reach, up or down; the others say nothing about themselves here. */
export async function readDevices(signal: AbortSignal): Promise<Metrics> {
	const reached = Object.entries(DEVICES).filter(([, device]) => device.reachable);
	return new Map(
		await Promise.all(
			reached.map(async ([name, { url }]) => {
				const health = (await answers(url, signal)) ? ("up" as const) : ("down" as const);
				return [name, { health }] as const;
			}),
		),
	);
}
