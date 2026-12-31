// Browser live voice engine: Web Audio capture with adaptive VAD, acoustic barge-in, and gapless streaming TTS.
import { DEFAULT_PAUSE_MS, speech } from "./hold.tsx";
import { encodeWav } from "./wav.ts";

export type LiveVoiceFailure = "blocked" | "noMicrophone" | "busy" | "unsupported" | "notReached";

export class LiveVoiceError extends Error {
	readonly why: LiveVoiceFailure;
	constructor(why: LiveVoiceFailure) {
		super(why);
		this.why = why;
	}
}

export type LiveVoiceState = "listening" | "hearing" | "transcribing" | "speaking" | "muted";

export type LiveVoiceHandlers = {
	onTranscript?: (text: string) => void;
	onStateChange?: (state: LiveVoiceState) => void;
	onLevel?: (level: number) => void;
	onError?: (why: LiveVoiceFailure) => void;
	onBargeIn?: () => void;
};

export type LiveVoiceOptions = LiveVoiceHandlers & {
	readonly pauseMs?: number;
};

type QueuedSentence = {
	readonly text: string;
	audio?: Promise<AudioBuffer>;
};

const BUFFER_SIZE = 1024;
const PRE_ROLL_MS = 300;
const TRAILING_SILENCE_KEEP_MS = 150;
const SPEECH_START_MS = 100;
const MIN_SPEECH_MS = 250;
const MAX_SPEECH_MS = 45_000;
const BARGE_IN_MS = 180;
const NOISE_FLOOR_MIN = 0.002;
const NOISE_FLOOR_MAX = 0.04;

/** Maps a `getUserMedia` error to a user-facing `LiveVoiceFailure`. */
export function mapMicrophoneError(error: unknown): LiveVoiceFailure {
	if (error instanceof LiveVoiceError) return error.why;
	if (error instanceof DOMException || (typeof error === "object" && error !== null && "name" in error)) {
		const name = (error as { name: unknown }).name;
		if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") return "blocked";
		if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError") return "busy";
		if (name === "NotFoundError" || name === "DevicesNotFoundError" || name === "OverconstrainedError")
			return "noMicrophone";
	}
	return "noMicrophone";
}

function getAudioContextCtor(): typeof AudioContext | undefined {
	if (typeof AudioContext !== "undefined") return AudioContext;
	return (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
	const binary = atob(base64);
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) {
		bytes[i] = binary.charCodeAt(i);
	}
	return bytes.buffer;
}

function rmsOf(samples: Float32Array): number {
	if (samples.length === 0) return 0;
	let sum = 0;
	for (let i = 0; i < samples.length; i++) {
		const s = samples[i]!;
		sum += s * s;
	}
	return Math.sqrt(sum / samples.length);
}

function concatSamples(chunks: readonly Float32Array[]): Float32Array {
	let total = 0;
	for (const chunk of chunks) total += chunk.length;
	const out = new Float32Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		out.set(chunk, offset);
		offset += chunk.length;
	}
	return out;
}

/**
 * Full-duplex hands-free voice engine backed by Web Audio API, adaptive RMS VAD, acoustic barge-in,
 * and gapless prefetched MP3 TTS playback.
 */
export class LiveVoiceEngine {
	#handlers: LiveVoiceHandlers;
	readonly #fallbackPauseMs: number;

	#audioCtx: AudioContext | undefined;
	#stream: MediaStream | undefined;
	#sourceNode: MediaStreamAudioSourceNode | undefined;
	#processorNode: ScriptProcessorNode | undefined;
	#muteGain: GainNode | undefined;
	#ttsAnalyser: AnalyserNode | undefined;
	#ttsAnalyserData: Uint8Array<ArrayBuffer> | undefined;

	#wakeLock: WakeLockSentinel | undefined;
	#visibilityListener: (() => void) | undefined;
	#ttsMeterRaf: number | undefined;

	#stopped = false;
	#muted = false;
	#state: LiveVoiceState = "listening";
	#smoothedLevel = 0;

	// Adaptive VAD state
	#noiseFloor = 0.008;
	#preRollChunks: Float32Array[] = [];
	#maxPreRollChunks = 4;
	#onsetChunks: Float32Array[] = [];
	#onsetMs = 0;
	#capturing = false;
	#capturedChunks: Float32Array[] = [];
	#capturedMs = 0;
	#silenceMs = 0;
	#bargeInMs = 0;
	#transcribingCount = 0;
	#recordingPromise: Promise<string> | undefined;

	// Gapless TTS queue state
	#ttsQueue: QueuedSentence[] = [];
	#ttsPlaying = false;
	#ttsGeneration = 0;
	#currentSource: AudioBufferSourceNode | undefined;
	#resolveCurrentPlay: (() => void) | undefined;

	constructor(options: LiveVoiceOptions = {}) {
		this.#handlers = {
			onTranscript: options.onTranscript,
			onStateChange: options.onStateChange,
			onLevel: options.onLevel,
			onError: options.onError,
			onBargeIn: options.onBargeIn,
		};
		this.#fallbackPauseMs = options.pauseMs ?? DEFAULT_PAUSE_MS;
	}

	/** Replaces event handlers (useful when the engine is started synchronously in a click handler before mount). */
	setHandlers(handlers: LiveVoiceHandlers): void {
		this.#handlers = handlers;
		this.#handlers.onStateChange?.(this.#state);
	}

	getState(): LiveVoiceState {
		return this.#state;
	}

	isMuted(): boolean {
		return this.#muted;
	}

	isSpeaking(): boolean {
		return this.#ttsPlaying;
	}

	/**
	 * Starts the engine. Call directly inside a user tap/click handler so iOS Safari unlocks AudioContext.
	 */
	async start(): Promise<void> {
		if (this.#stopped) return;
		const AudioCtx = getAudioContextCtor();
		if (AudioCtx === undefined || navigator.mediaDevices?.getUserMedia === undefined) {
			throw new LiveVoiceError("unsupported");
		}

		// Synchronously create and unlock AudioContext within the user gesture for iOS Safari.
		const ctx = new AudioCtx();
		this.#audioCtx = ctx;
		try {
			if (ctx.state === "suspended") void ctx.resume().catch(() => {});
			const silent = ctx.createBuffer(1, 1, ctx.sampleRate);
			const src = ctx.createBufferSource();
			src.buffer = silent;
			src.connect(ctx.destination);
			src.start(0);
		} catch {
			// Best-effort iOS unlock; continue to getUserMedia.
		}

		let stream: MediaStream;
		try {
			stream = await navigator.mediaDevices.getUserMedia({
				audio: {
					echoCancellation: true,
					noiseSuppression: true,
					autoGainControl: true,
				},
			});
		} catch (error) {
			this.stop();
			throw new LiveVoiceError(mapMicrophoneError(error));
		}

		if (this.#stopped) {
			for (const track of stream.getTracks()) track.stop();
			return;
		}

		this.#stream = stream;
		this.#maxPreRollChunks = Math.max(1, Math.ceil((ctx.sampleRate * (PRE_ROLL_MS / 1000)) / BUFFER_SIZE));

		if (ctx.state === "suspended") {
			await ctx.resume().catch(() => {});
		}
		if (this.#stopped) return;

		const source = ctx.createMediaStreamSource(stream);
		const processor = ctx.createScriptProcessor(BUFFER_SIZE, 1, 1);
		const muteGain = ctx.createGain();
		muteGain.gain.value = 0;

		if (typeof ctx.createAnalyser === "function") {
			const analyser = ctx.createAnalyser();
			analyser.fftSize = 256;
			analyser.connect(ctx.destination);
			this.#ttsAnalyser = analyser;
			this.#ttsAnalyserData = new Uint8Array(new ArrayBuffer(analyser.fftSize));
		}

		processor.onaudioprocess = (event) => {
			if (this.#stopped) return;
			const input = event.inputBuffer.getChannelData(0);
			this.#processAudioFrame(input, ctx.sampleRate);
		};

		source.connect(processor);
		processor.connect(muteGain);
		muteGain.connect(ctx.destination);

		this.#sourceNode = source;
		this.#processorNode = processor;
		this.#muteGain = muteGain;

		this.#acquireWakeLock();
		if (typeof document !== "undefined") {
			this.#visibilityListener = () => {
				if (!this.#stopped && document.visibilityState === "visible") {
					this.#acquireWakeLock();
					if (this.#audioCtx?.state === "suspended") {
						void this.#audioCtx.resume().catch(() => {});
					}
				}
			};
			document.addEventListener("visibilitychange", this.#visibilityListener);
		}

		this.#updateState();
	}

	/** Mutes or unmutes microphone capture and barge-in. */
	setMuted(muted: boolean): void {
		if (this.#muted === muted) return;
		this.#muted = muted;
		if (muted) {
			this.#resetCapture();
			this.#bargeInMs = 0;
			if (!this.#ttsPlaying) this.#emitLevel(0);
		}
		this.#updateState();
	}

	/** Enqueues a spoken sentence for gapless TTS playback, prefetching while earlier audio plays. */
	enqueueSentence(text: string): void {
		if (this.#stopped) return;
		const trimmed = text.trim();
		if (trimmed.length === 0) return;

		const item: QueuedSentence = { text: trimmed };
		this.#ttsQueue.push(item);

		if (!this.#ttsPlaying) {
			void this.#drainTtsQueue(this.#ttsGeneration);
		} else if (this.#ttsQueue.length === 1) {
			// Prefetch the immediate next sentence while the current one is playing.
			this.#prefetch(item, this.#ttsGeneration);
		}
	}

	/** Immediately stops current TTS playback, clears pending sentences, and advances generation. */
	interruptPlayback(): void {
		this.#ttsGeneration++;
		this.#ttsQueue.length = 0;
		const source = this.#currentSource;
		this.#currentSource = undefined;
		if (source !== undefined) {
			source.onended = null;
			try {
				source.stop();
			} catch {
				// Already stopped.
			}
			try {
				source.disconnect();
			} catch {
				// Already disconnected.
			}
		}
		const resolve = this.#resolveCurrentPlay;
		this.#resolveCurrentPlay = undefined;
		resolve?.();

		this.#ttsPlaying = false;
		this.#stopTtsMeter();
		this.#bargeInMs = 0;
		this.#updateState();
	}

	/** Stops capture, playback, Wake Lock, and releases all browser media resources. */
	stop(): void {
		if (this.#stopped) return;
		this.#stopped = true;
		this.interruptPlayback();
		this.#resetCapture();

		if (this.#processorNode !== undefined) {
			this.#processorNode.onaudioprocess = null;
			try {
				this.#processorNode.disconnect();
			} catch {}
			this.#processorNode = undefined;
		}
		if (this.#sourceNode !== undefined) {
			try {
				this.#sourceNode.disconnect();
			} catch {}
			this.#sourceNode = undefined;
		}
		if (this.#muteGain !== undefined) {
			try {
				this.#muteGain.disconnect();
			} catch {}
			this.#muteGain = undefined;
		}
		if (this.#ttsAnalyser !== undefined) {
			try {
				this.#ttsAnalyser.disconnect();
			} catch {}
			this.#ttsAnalyser = undefined;
			this.#ttsAnalyserData = undefined;
		}
		if (this.#stream !== undefined) {
			for (const track of this.#stream.getTracks()) track.stop();
			this.#stream = undefined;
		}
		if (this.#audioCtx !== undefined) {
			const ctx = this.#audioCtx;
			this.#audioCtx = undefined;
			void ctx.close().catch(() => {});
		}
		if (this.#visibilityListener !== undefined && typeof document !== "undefined") {
			document.removeEventListener("visibilitychange", this.#visibilityListener);
			this.#visibilityListener = undefined;
		}
		if (this.#wakeLock !== undefined) {
			const lock = this.#wakeLock;
			this.#wakeLock = undefined;
			void lock.release().catch(() => {});
		}
		this.#emitLevel(0);
	}

	#acquireWakeLock(): void {
		const wakeLockApi = (
			navigator as Navigator & { wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinel> } }
		).wakeLock;
		if (wakeLockApi === undefined) return;
		void wakeLockApi
			.request("screen")
			.then((sentinel) => {
				if (this.#stopped) {
					void sentinel.release().catch(() => {});
					return;
				}
				this.#wakeLock = sentinel;
			})
			.catch(() => {});
	}

	#processAudioFrame(input: Float32Array, sampleRate: number): void {
		const frameMs = (input.length / sampleRate) * 1000;
		const rms = rmsOf(input);

		if (this.#muted) {
			if (!this.#ttsPlaying) this.#emitLevel(0);
			return;
		}

		// Copy frame because ScriptProcessorNode reuses the underlying buffer.
		const frame = new Float32Array(input);

		// Acoustic barge-in while TTS is playing.
		if (this.#ttsPlaying) {
			this.#pushPreRoll(frame);
			const bargeInThreshold = Math.max(0.045, this.#noiseFloor * 5.5);
			if (rms > bargeInThreshold) {
				this.#bargeInMs += frameMs;
				this.#onsetChunks.push(frame);
				if (this.#bargeInMs >= BARGE_IN_MS) {
					this.interruptPlayback();
					this.#handlers.onBargeIn?.();
					this.#beginCapture(this.#bargeInMs);
				}
			} else {
				this.#bargeInMs = 0;
				this.#onsetChunks.length = 0;
			}
			return;
		}

		// Emit smoothed mic level when not speaking.
		const normalized = Math.min(1, rms * 10);
		this.#emitLevel(normalized);

		const startThreshold = Math.max(0.015, this.#noiseFloor * 3.2);
		const sustainThreshold = Math.max(0.012, this.#noiseFloor * 2.5);

		if (!this.#capturing) {
			if (rms > startThreshold) {
				this.#onsetMs += frameMs;
				this.#onsetChunks.push(frame);
				if (this.#onsetMs >= SPEECH_START_MS) {
					this.#beginCapture(this.#onsetMs);
				}
			} else {
				// Adapt noise floor slowly during quiet listening.
				this.#noiseFloor = Math.max(
					NOISE_FLOOR_MIN,
					Math.min(NOISE_FLOOR_MAX, this.#noiseFloor * 0.96 + Math.min(rms, 0.05) * 0.04),
				);
				if (this.#onsetChunks.length > 0) {
					for (const chunk of this.#onsetChunks) this.#pushPreRoll(chunk);
					this.#onsetChunks.length = 0;
				}
				this.#onsetMs = 0;
				this.#pushPreRoll(frame);
			}
			return;
		}

		// Actively capturing user speech.
		this.#capturedChunks.push(frame);
		this.#capturedMs += frameMs;

		if (rms < sustainThreshold) {
			this.#silenceMs += frameMs;
		} else {
			this.#silenceMs = 0;
		}

		const pauseMs = speech()?.pauseMs ?? this.#fallbackPauseMs;
		if (this.#silenceMs >= pauseMs || this.#capturedMs >= MAX_SPEECH_MS) {
			const voicedMs = this.#capturedMs - this.#silenceMs;
			const chunks = this.#capturedChunks;
			const trailingSilenceMs = this.#silenceMs;
			const recordingPromise = this.#recordingPromise;
			this.#resetCapture();
			this.#updateState();
			if (voicedMs >= MIN_SPEECH_MS && chunks.length > 0) {
				void this.#transcribe(chunks, sampleRate, trailingSilenceMs, recordingPromise);
			}
		}
	}

	#pushPreRoll(frame: Float32Array): void {
		this.#preRollChunks.push(frame);
		while (this.#preRollChunks.length > this.#maxPreRollChunks) {
			this.#preRollChunks.shift();
		}
	}

	#beginCapture(initialMs: number): void {
		this.#capturing = true;
		this.#capturedChunks = [...this.#preRollChunks, ...this.#onsetChunks];
		this.#preRollChunks = [];
		this.#onsetChunks = [];
		this.#onsetMs = 0;
		this.#bargeInMs = 0;
		this.#capturedMs = initialMs;
		this.#silenceMs = 0;
		const calls = speech();
		if (calls !== undefined) {
			const promise = calls.recording();
			// Prevent unhandled rejections if capture is cancelled before #transcribe awaits it.
			promise.catch(() => {});
			this.#recordingPromise = promise;
		} else {
			this.#recordingPromise = undefined;
		}
		this.#updateState();
	}

	#resetCapture(): void {
		this.#capturing = false;
		this.#capturedChunks = [];
		this.#onsetChunks = [];
		this.#onsetMs = 0;
		this.#capturedMs = 0;
		this.#silenceMs = 0;
		this.#recordingPromise = undefined;
	}

	async #transcribe(
		chunks: readonly Float32Array[],
		sampleRate: number,
		trailingSilenceMs: number,
		recordingPromise: Promise<string> | undefined,
	): Promise<void> {
		const calls = speech();
		if (calls === undefined) {
			this.#handlers.onError?.("notReached");
			return;
		}
		this.#transcribingCount++;
		this.#updateState();
		try {
			const samples = concatSamples(chunks);
			const trimMs = Math.max(0, trailingSilenceMs - TRAILING_SILENCE_KEEP_MS);
			const trimSamples = Math.min(samples.length, Math.floor((trimMs / 1000) * sampleRate));
			const trimmed = trimSamples > 0 ? samples.subarray(0, samples.length - trimSamples) : samples;
			const wav = encodeWav(trimmed, sampleRate);
			let url: string;
			if (recordingPromise !== undefined) {
				try {
					url = await recordingPromise;
				} catch {
					if (this.#stopped) return;
					url = await calls.recording();
				}
			} else {
				url = await calls.recording();
			}
			if (this.#stopped) return;
			const response = await fetch(url, { method: "PUT", body: wav });
			if (this.#stopped) return;
			if (!response.ok) {
				this.#handlers.onError?.("notReached");
				return;
			}
			const data = (await response.json()) as { readonly text?: unknown };
			if (this.#stopped) return;
			const text = typeof data.text === "string" ? data.text.trim() : "";
			if (text.length > 0) {
				this.#handlers.onTranscript?.(text);
			}
		} catch {
			if (!this.#stopped) this.#handlers.onError?.("notReached");
		} finally {
			this.#transcribingCount = Math.max(0, this.#transcribingCount - 1);
			this.#updateState();
		}
	}

	#prefetch(item: QueuedSentence, generation: number): Promise<AudioBuffer> {
		if (item.audio !== undefined) return item.audio;
		const promise = this.#fetchAndDecode(item.text, generation);
		// Prevent unhandled rejections if interrupted before awaited.
		promise.catch(() => {});
		item.audio = promise;
		return promise;
	}

	async #fetchAndDecode(text: string, generation: number): Promise<AudioBuffer> {
		const calls = speech();
		const ctx = this.#audioCtx;
		if (calls === undefined || ctx === undefined) {
			throw new LiveVoiceError("notReached");
		}
		const mp3Base64 = await calls.say(text);
		if (this.#stopped || generation !== this.#ttsGeneration) {
			throw new Error("interrupted");
		}
		const buffer = base64ToArrayBuffer(mp3Base64);
		return await ctx.decodeAudioData(buffer);
	}

	async #drainTtsQueue(generation: number): Promise<void> {
		this.#ttsPlaying = true;
		this.#updateState();
		this.#startTtsMeter();

		try {
			while (!this.#stopped && generation === this.#ttsGeneration) {
				const item = this.#ttsQueue.shift();
				if (item === undefined) break;

				// Prefetch the next sentence while we fetch/play this one.
				const next = this.#ttsQueue[0];
				if (next !== undefined) this.#prefetch(next, generation);

				let audioBuffer: AudioBuffer;
				try {
					audioBuffer = await this.#prefetch(item, generation);
				} catch {
					if (this.#stopped || generation !== this.#ttsGeneration) return;
					this.#handlers.onError?.("notReached");
					continue;
				}

				if (this.#stopped || generation !== this.#ttsGeneration) return;

				// Ensure next sentence is prefetched if it arrived while decoding.
				const upcoming = this.#ttsQueue[0];
				if (upcoming !== undefined) this.#prefetch(upcoming, generation);

				await this.#playBuffer(audioBuffer, generation);
			}
		} finally {
			if (generation === this.#ttsGeneration) {
				this.#ttsPlaying = false;
				this.#stopTtsMeter();
				if (this.#muted) this.#emitLevel(0);
				this.#updateState();
			}
		}
	}

	async #playBuffer(buffer: AudioBuffer, generation: number): Promise<void> {
		const ctx = this.#audioCtx;
		if (ctx === undefined || this.#stopped || generation !== this.#ttsGeneration) return;
		if (ctx.state === "suspended") {
			await ctx.resume().catch(() => {});
		}
		if (this.#stopped || generation !== this.#ttsGeneration) return;

		await new Promise<void>((resolve) => {
			const source = ctx.createBufferSource();
			source.buffer = buffer;
			source.connect(this.#ttsAnalyser ?? ctx.destination);
			this.#currentSource = source;
			this.#resolveCurrentPlay = resolve;
			source.onended = () => {
				if (this.#currentSource === source) {
					this.#currentSource = undefined;
					this.#resolveCurrentPlay = undefined;
				}
				try {
					source.disconnect();
				} catch {}
				resolve();
			};
			try {
				source.start(0);
			} catch {
				this.#currentSource = undefined;
				this.#resolveCurrentPlay = undefined;
				resolve();
			}
		});
	}

	#startTtsMeter(): void {
		if (this.#ttsMeterRaf !== undefined || typeof requestAnimationFrame !== "function") return;
		const tick = () => {
			if (this.#stopped || !this.#ttsPlaying) {
				this.#ttsMeterRaf = undefined;
				return;
			}
			const analyser = this.#ttsAnalyser;
			const data = this.#ttsAnalyserData;
			if (analyser !== undefined && data !== undefined) {
				analyser.getByteTimeDomainData(data);
				let sum = 0;
				for (let i = 0; i < data.length; i++) {
					const centered = (data[i]! - 128) / 128;
					sum += centered * centered;
				}
				const rms = Math.sqrt(sum / data.length);
				this.#emitLevel(Math.min(1, rms * 4.5));
			}
			this.#ttsMeterRaf = requestAnimationFrame(tick);
		};
		this.#ttsMeterRaf = requestAnimationFrame(tick);
	}

	#stopTtsMeter(): void {
		if (this.#ttsMeterRaf !== undefined && typeof cancelAnimationFrame === "function") {
			cancelAnimationFrame(this.#ttsMeterRaf);
		}
		this.#ttsMeterRaf = undefined;
	}

	#emitLevel(raw: number): void {
		const clamped = Math.max(0, Math.min(1, raw));
		this.#smoothedLevel = this.#smoothedLevel * 0.72 + clamped * 0.28;
		if (this.#smoothedLevel < 0.005) this.#smoothedLevel = 0;
		this.#handlers.onLevel?.(this.#smoothedLevel);
	}

	#updateState(): void {
		let next: LiveVoiceState;
		if (this.#ttsPlaying) next = "speaking";
		else if (this.#muted) next = "muted";
		else if (this.#capturing) next = "hearing";
		else if (this.#transcribingCount > 0) next = "transcribing";
		else next = "listening";

		if (next !== this.#state) {
			this.#state = next;
			this.#handlers.onStateChange?.(next);
		}
	}
}
