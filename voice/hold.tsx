// The page's one hold of `Speech`, for the page's life: a voice reads on while the button that started it is scrolled
// away. The buttons reach it through `speech`.
import { BACKGROUND_CONTEXT, checkValue, num, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { type Held, plugin, useHeld, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useEffect } from "react";
import { Speech } from "./contract.ts";

export const DEFAULT_PAUSE_MS = 1000;

const StoredVoice = obj({ voice: str(), speed: num(), pauseMs: opt(num()) });

/** How answers are spoken and how live voice waits before sending in this browser. */
export const Voice = plugin("fosskar.voice").pageSlot<{
	readonly voice: string;
	readonly speed: number;
	readonly pauseMs: number;
}>("voice", {
	initial: { voice: "warm", speed: 1, pauseMs: DEFAULT_PAUSE_MS },
	stored: {
		version: 1,
		parse: (value) => {
			if (checkValue(StoredVoice, value) !== undefined) return undefined;
			const parsed = value as { readonly voice: string; readonly speed: number; readonly pauseMs?: number };
			return { voice: parsed.voice, speed: parsed.speed, pauseMs: parsed.pauseMs ?? DEFAULT_PAUSE_MS };
		},
	},
});

export type SpeechCalls = {
	readonly recording: () => Promise<string>;
	readonly say: (text: string) => Promise<string>;
	readonly pauseMs: number;
};

let calls: SpeechCalls | undefined;

/** The server's calls and current voice timing; `undefined` until the page reached it. */
export const speech = (): SpeechCalls | undefined => calls;

const callsOf = ({ plain }: Held<typeof Speech>, voice: string, speed: number, pauseMs: number): SpeechCalls => ({
	recording: async () => (await plain.recording({}, BACKGROUND_CONTEXT)).url,
	say: async (text) => (await plain.say({ text, voice, speed }, BACKGROUND_CONTEXT)).mp3,
	pauseMs,
});

export function VoiceHold() {
	const hold = useHeld(Speech, {}, []);
	const [{ voice, speed, pauseMs }] = usePageSlot(Voice);
	const held = hold.kind === "ready" ? hold.held : undefined;
	useEffect(() => {
		calls = held === undefined ? undefined : callsOf(held, voice, speed, pauseMs);
		return () => {
			calls = undefined;
		};
	}, [held, voice, speed, pauseMs]);
	return null;
}
