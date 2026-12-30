// The calls to the speech servers, both in OpenAI's shape.
import { STT, TTS } from "./config.ts";
import type { Voices } from "./contract.ts";

/** What `recording` says; `""`: nothing was heard. */
export async function transcribe(recording: Blob, signal: AbortSignal): Promise<string> {
	const form = new FormData();
	form.set("file", recording, "recording");
	const answer = await fetch(`${STT}/v1/audio/transcriptions`, { method: "POST", body: form, signal });
	if (!answer.ok) throw new Error(`the speech-to-text server answered ${answer.status}`);
	const { text } = (await answer.json()) as { text: string };
	return text.trim();
}

/** `text` spoken by `voice`, as MP3. */
export async function say(text: string, voice: string, speed: number, signal: AbortSignal): Promise<Buffer> {
	const answer = await fetch(`${TTS}/v1/audio/speech`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ input: text, voice, speed, response_format: "mp3" }),
		signal,
	});
	if (!answer.ok) throw new Error(`the text-to-speech server answered ${answer.status}`);
	return Buffer.from(await answer.arrayBuffer());
}

export async function voices(signal: AbortSignal): Promise<Voices> {
	const answer = await fetch(`${TTS}/v1/voices`, { signal });
	if (!answer.ok) throw new Error(`the text-to-speech server answered ${answer.status}`);
	const { cloned, presets } = (await answer.json()) as { cloned: string[]; presets: string[] };
	return { own: cloned, presets };
}

/** A request's body whole. */
export async function wholeBody(body: AsyncIterable<Uint8Array>): Promise<Blob> {
	const chunks: Uint8Array<ArrayBuffer>[] = [];
	for await (const chunk of body) chunks.push(new Uint8Array(chunk));
	return new Blob(chunks);
}

export type SpeechServers = {
	readonly transcribe: typeof transcribe;
	readonly say: typeof say;
	readonly voices: typeof voices;
};
export const SPEECH_SERVERS: SpeechServers = { transcribe, say, voices };
