// The one voice of the page: reads an answer piece by piece, each fetched while the one before plays. Another answer
// takes over; a press on the same one stops it.
import { useSyncExternalStore } from "react";
import { speech } from "./hold.tsx";

export type Playing = { readonly key: string; readonly state: "loading" | "speaking" | "failed" };

let playing: Playing | undefined;
let stopCurrent: (() => void) | undefined;
let audio: HTMLAudioElement | undefined;
let silence: string | undefined;
const listeners = new Set<() => void>();

function set(next: Playing | undefined): void {
	playing = next;
	for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => void listeners.delete(listener);
};

/** How answer `key` is being read; `undefined`: it isn't. */
export function usePlaying(key: string): Playing["state"] | undefined {
	return useSyncExternalStore(subscribe, () => (playing?.key === key ? playing.state : undefined));
}

/** A moment of silence: iOS lets an audio element play later only if a press played it first. */
const SILENCE = "UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";

export function stop(): void {
	stopCurrent?.();
}

/** Reads `texts` out as answer `key`; call it from a press. */
export async function read(key: string, texts: readonly string[]): Promise<void> {
	stop();
	const calls = speech();
	const [first, ...rest] = texts;
	if (calls === undefined || first === undefined) return set({ key, state: "failed" });
	audio ??= new Audio();
	const element = audio;
	const ending = new AbortController();
	const { signal } = ending;
	stopCurrent = () => {
		ending.abort();
		element.pause();
		stopCurrent = undefined;
		set(undefined);
	};
	set({ key, state: "loading" });
	// A blob, as the page's policy plays no `data:` address.
	silence ??= blobOf(SILENCE, "audio/wav");
	element.src = silence;
	void element.play().catch(() => {});
	const fetched = (text: string) => {
		const mp3 = calls.say(text);
		// Awaited once its turn comes; until then a failure is nobody's.
		mp3.catch(() => {});
		return mp3;
	};
	try {
		let next: Promise<string> | undefined = fetched(first);
		while (next !== undefined) {
			const mp3: string = await next;
			if (signal.aborted) return;
			const after = rest.shift();
			next = after === undefined ? undefined : fetched(after);
			set({ key, state: "speaking" });
			await played(element, mp3, signal);
			if (signal.aborted) return;
		}
		stopCurrent = undefined;
		set(undefined);
	} catch {
		if (signal.aborted) return;
		stopCurrent = undefined;
		set({ key, state: "failed" });
	}
}

/** Plays `mp3` (base64) to its end, or until `signal`. */
async function played(element: HTMLAudioElement, mp3: string, signal: AbortSignal): Promise<void> {
	const url = blobOf(mp3, "audio/mpeg");
	try {
		await new Promise<void>((resolve, reject) => {
			signal.addEventListener("abort", () => resolve(), { once: true });
			element.onended = () => resolve();
			element.onerror = () => reject(new Error("the browser can't play it"));
			element.src = url;
			element.play().catch(reject);
		});
	} finally {
		element.onended = null;
		element.onerror = null;
		URL.revokeObjectURL(url);
	}
}

/** The address of `base64`'s bytes in this page. */
function blobOf(base64: string, type: string): string {
	const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
	return URL.createObjectURL(new Blob([bytes], { type }));
}
