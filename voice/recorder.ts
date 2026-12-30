// One recording from the microphone, and what it says.
import { speech } from "./hold.tsx";

export type Failure = "blocked" | "noMicrophone" | "unsupported" | "notReached" | "nothing";

export class RecordingFailure extends Error {
	readonly why: Failure;
	constructor(why: Failure) {
		super(why);
		this.why = why;
	}
}

export type Recording = {
	/** Ends it and answers the words. */
	readonly finish: () => Promise<string>;
	/** Ends it and drops it. */
	readonly cancel: () => void;
};

/** Starts recording; rejects with a `RecordingFailure`. */
export async function record(): Promise<Recording> {
	if (navigator.mediaDevices === undefined || typeof MediaRecorder === "undefined")
		throw new RecordingFailure("unsupported");
	const stream = await navigator.mediaDevices
		.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
		.catch((error: unknown) => {
			const refused = error instanceof DOMException && error.name === "NotAllowedError";
			throw new RecordingFailure(refused ? "blocked" : "noMicrophone");
		});
	const release = () => {
		for (const track of stream.getTracks()) track.stop();
	};
	// Speech needs no more, and an hour of it stays small.
	const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 32_000 });
	const chunks: Blob[] = [];
	recorder.ondataavailable = ({ data }) => chunks.push(data);
	const ended = new Promise<void>((resolve) => {
		recorder.onstop = () => resolve();
	});
	recorder.start(1000);
	const end = () => {
		if (recorder.state !== "inactive") recorder.stop();
		release();
	};
	return {
		cancel: end,
		finish: async () => {
			end();
			await ended;
			return heard(new Blob(chunks, { type: recorder.mimeType }));
		},
	};
}

async function heard(recording: Blob): Promise<string> {
	const url = await speech()
		?.recording()
		.catch(() => undefined);
	if (url === undefined) throw new RecordingFailure("notReached");
	const answer = await fetch(url, { method: "PUT", body: recording }).catch(() => undefined);
	if (answer?.ok !== true) throw new RecordingFailure("notReached");
	const { text } = (await answer.json()) as { text: string };
	if (text === "") throw new RecordingFailure("nothing");
	return text;
}
