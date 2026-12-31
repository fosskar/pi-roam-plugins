// Page tests for MicButton (push-to-dictate outside a session, Live Voice Mode inside a session) and VoiceSettings.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { MicButton } from "../mic-button.tsx";
import { VoiceSettings } from "../settings.tsx";

let page: PageStandIns;
let stopped: number;
let closedAudioCtx: number;
let refusal: Error | undefined;
const inserted: unknown[] = [];

class FakeRecorder {
	state = "inactive";
	mimeType = "audio/webm";
	onstop: (() => void) | undefined;
	start() {
		this.state = "recording";
	}
	stop() {
		this.state = "inactive";
		this.onstop?.();
	}
}

class FakeAudioContext {
	state: AudioContextState = "running";
	sampleRate = 48_000;
	destination = {};
	async resume() {
		this.state = "running";
	}
	async close() {
		closedAudioCtx++;
		this.state = "closed";
	}
	createBuffer(_channels: number, length: number, sampleRate: number) {
		return { length, sampleRate, numberOfChannels: 1 };
	}
	createBufferSource() {
		return {
			buffer: null,
			onended: null as (() => void) | null,
			connect() {},
			disconnect() {},
			start() {},
			stop() {},
		};
	}
	createMediaStreamSource() {
		return { connect() {}, disconnect() {} };
	}
	createScriptProcessor() {
		return {
			onaudioprocess: null as ((event: AudioProcessingEvent) => void) | null,
			connect() {},
			disconnect() {},
		};
	}
	createGain() {
		return { gain: { value: 1 }, connect() {}, disconnect() {} };
	}
	createAnalyser() {
		return {
			fftSize: 256,
			connect() {},
			disconnect() {},
			getByteTimeDomainData(arr: Uint8Array) {
				arr.fill(128);
			},
		};
	}
	async decodeAudioData() {
		return { length: 1, sampleRate: 48_000, numberOfChannels: 1 };
	}
}

const workspace = ids.workspace("pi");

beforeEach(async () => {
	stopped = 0;
	closedAudioCtx = 0;
	refusal = undefined;
	inserted.length = 0;
	page = await pageStandIns(
		{
			tree: { workspace, kind: ids.kind("pi.things.pi"), name: "Root", things: [] },
			builtIns: ["things", "preferences"],
		},
		context,
	);
	Object.defineProperty(navigator, "mediaDevices", {
		configurable: true,
		value: {
			getUserMedia: async () => {
				if (refusal !== undefined) throw refusal;
				return { getTracks: () => [{ stop: () => stopped++ }] };
			},
		},
	});
	Object.defineProperty(globalThis, "MediaRecorder", { configurable: true, value: FakeRecorder });
	Object.defineProperty(globalThis, "AudioContext", { configurable: true, value: FakeAudioContext });
});
afterEach(() => page.close(context));

const press = async (name: string) => page.user.click(await page.screen.findByRole("button", { name }));

it("drops a recording outside a session: nothing written, the microphone let go of", async () => {
	page.render(<MicButton focus={() => {}} insert={(value) => inserted.push(value)} where={{ workspace }} />);
	await press("Dictate");
	await page.screen.findByText("0:00");
	await press("Discard the recording");
	await page.screen.findByRole("button", { name: "Dictate" });
	assert.equal(stopped, 1);
	assert.deepEqual(inserted, []);
	assert.deepEqual(page.errors, []);
});

it("says that the browser blocks the microphone when dictating", async () => {
	page.render(<MicButton focus={() => {}} insert={(value) => inserted.push(value)} where={{ workspace }} />);
	refusal = new DOMException("no", "NotAllowedError");
	await press("Dictate");
	await page.screen.findByText(/Microphone blocked/);
	await page.screen.findByRole("button", { name: "Dictate" });
});

it("enters live voice mode inside a session, toggles mute, and exits cleanly", async () => {
	const session = "01900000-0000-7000-8000-000000000001" as SessionId;
	const conversation = "1" as ConversationKey;
	page.render(
		<MicButton
			focus={() => {}}
			insert={(value) => inserted.push(value)}
			where={{ workspace, session, conversation }}
		/>,
	);
	await press("Live voice");
	await page.screen.findByText("Listening");
	await press("Mute microphone");
	await page.screen.findByText("Muted");
	await press("Unmute microphone");
	await page.screen.findByText("Listening");
	await press("Exit live voice");
	await page.screen.findByRole("button", { name: "Live voice" });
	assert.equal(stopped, 1);
	assert.equal(closedAudioCtx, 1);
});

it("maps a busy microphone error in live voice mode", async () => {
	const session = "01900000-0000-7000-8000-000000000001" as SessionId;
	const conversation = "1" as ConversationKey;
	refusal = new DOMException("busy", "NotReadableError");
	page.render(
		<MicButton
			focus={() => {}}
			insert={(value) => inserted.push(value)}
			where={{ workspace, session, conversation }}
		/>,
	);
	await press("Live voice");
	await page.screen.findByText("Microphone is busy");
	await page.screen.findByRole("button", { name: "Live voice" });
	assert.equal(closedAudioCtx, 1);
});

it("shows the Pause before sending setting in VoiceSettings", async () => {
	page.render(<VoiceSettings />);
	await page.screen.findByText("Pause before sending");
	await page.screen.findByText("0.6 s");
});
