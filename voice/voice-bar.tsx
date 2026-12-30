// Live Voice Mode session controller and compact mobile-friendly voice bar.
import { IconButton } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
	type AssistantMessage,
	CloseIcon,
	type ConversationView,
	type Held,
	type LiveState,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { isStopCommand, SpeechChunker } from "./chunker.ts";
import { VoiceMode } from "./contract.ts";
import { MicIcon, MicOffIcon } from "./icons.tsx";
import type { LiveVoiceEngine, LiveVoiceFailure, LiveVoiceState } from "./live-voice.ts";
import { messages } from "./messages.ts";
import styles from "./voice.module.css";

export type VoiceBarStatus = "starting" | "listening" | "hearing" | "transcribing" | "thinking" | "speaking" | "muted";

const VIEW_READ = ["view"] as const;
const NO_READ = [] as const;

function extractAssistantText(message: AssistantMessage | undefined): string {
	if (message === undefined || !Array.isArray(message.content)) return "";
	let text = "";
	for (const part of message.content) {
		if (part.type === "text" && typeof part.text === "string") {
			text += part.text;
		}
	}
	return text;
}

type LiveVoiceSessionProps = {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly engine: LiveVoiceEngine;
	readonly starting: boolean;
	readonly onExit: () => void;
};

export function LiveVoiceSession({ session, conversation, engine, starting, onExit }: LiveVoiceSessionProps) {
	const { t } = useMessages(messages);
	const modeHold = useHeld(VoiceMode, { session, conversation }, NO_READ);
	const convHold = useHeld(AgentConversation, { session, conversation }, VIEW_READ);

	const [engineState, setEngineState] = useState<LiveVoiceState>(() => engine.getState());
	const [muted, setMuted] = useState(() => engine.isMuted());
	const [notice, setNotice] = useState<LiveVoiceFailure>();

	const orbRef = useRef<HTMLButtonElement>(null);
	const modePlainRef = useRef<Held<typeof VoiceMode>["plain"] | undefined>(undefined);
	const convHeldRef = useRef<Held<typeof AgentConversation, typeof VIEW_READ> | undefined>(undefined);
	const busyRef = useRef(false);

	// Streaming TTS tracking state (kept in refs so high-frequency token updates don't re-trigger handlers).
	const initializedRef = useRef(false);
	const lastCommittedEntryIdRef = useRef(0);
	const baselineStreamTsRef = useRef<number | undefined>(undefined);
	const activeStreamTsRef = useRef<number | undefined>(undefined);
	const spokenTimestampsRef = useRef(new Set<number>());
	const chunkerRef = useRef<SpeechChunker | undefined>(undefined);
	chunkerRef.current ??= new SpeechChunker(t("codeLeftOut"));

	const convHeld = convHold.kind === "ready" ? convHold.held : undefined;
	convHeldRef.current = convHeld;

	const view = (convHeld?.data.view ?? null) as ConversationView | null;
	const live = view?.docs?.["pi.live"] as LiveState | undefined;
	const busy = live?.run !== undefined;
	busyRef.current = busy;

	// Activate VoiceMode on the session worker while mounted, deactivate on exit/unmount.
	const modePlain = modeHold.kind === "ready" ? modeHold.held.plain : undefined;
	useEffect(() => {
		if (modePlain === undefined) return;
		modePlainRef.current = modePlain;
		void modePlain.set({ active: true }, BACKGROUND_CONTEXT).catch(() => {});
	}, [modePlain]);

	useEffect(() => {
		return () => {
			engine.stop();
			void modePlainRef.current?.set({ active: false }, BACKGROUND_CONTEXT).catch(() => {});
		};
	}, [engine]);

	const suppressCurrentStream = useCallback(() => {
		if (activeStreamTsRef.current !== undefined) {
			spokenTimestampsRef.current.add(activeStreamTsRef.current);
			activeStreamTsRef.current = undefined;
		}
		chunkerRef.current?.reset();
	}, []);

	// Wire engine callbacks.
	useEffect(() => {
		engine.setHandlers({
			onStateChange: (next) => {
				setEngineState(next);
				if (next === "hearing" || next === "speaking") setNotice(undefined);
			},
			onLevel: (level) => {
				orbRef.current?.style.setProperty("--voice-level", level.toFixed(3));
			},
			onError: (why) => {
				setNotice(why);
			},
			onBargeIn: () => {
				suppressCurrentStream();
			},
			onTranscript: (text) => {
				const wasBusyOrSpeaking = busyRef.current || engine.isSpeaking();
				engine.interruptPlayback();
				suppressCurrentStream();
				setNotice(undefined);

				const held = convHeldRef.current;
				if (isStopCommand(text) && wasBusyOrSpeaking) {
					void held?.can.stop?.abort(BACKGROUND_CONTEXT).catch(() => {});
					return;
				}
				void held?.can.send
					?.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() }, BACKGROUND_CONTEXT)
					.catch(() => {});
			},
		});
	}, [engine, suppressCurrentStream]);

	// Watch AgentConversation view for new streaming & committed assistant answers.
	useEffect(() => {
		if (view === null) return;
		const chunker = chunkerRef.current!;
		const currentLive = view.docs?.["pi.live"] as LiveState | undefined;
		const streamingMsg = currentLive?.generation?.message as AssistantMessage | undefined;

		if (!initializedRef.current) {
			initializedRef.current = true;
			let maxId = 0;
			for (const entry of view.entries) {
				if (entry.id > maxId) maxId = entry.id;
			}
			lastCommittedEntryIdRef.current = maxId;
			baselineStreamTsRef.current = streamingMsg?.timestamp;
			return;
		}

		// 1. Check newly committed assistant entries.
		for (const entry of view.entries) {
			if (entry.id <= lastCommittedEntryIdRef.current) continue;
			lastCommittedEntryIdRef.current = entry.id;
			if (entry.kind !== "pi.assistant") continue;

			const msg = entry.model?.[0] as AssistantMessage | undefined;
			const finalText = extractAssistantText(msg);
			if (msg === undefined || finalText.length === 0) continue;
			if (spokenTimestampsRef.current.has(msg.timestamp) || msg.timestamp === baselineStreamTsRef.current) continue;

			if (msg.timestamp === activeStreamTsRef.current) {
				for (const sentence of chunker.push(finalText)) engine.enqueueSentence(sentence);
				for (const sentence of chunker.flush()) engine.enqueueSentence(sentence);
				activeStreamTsRef.current = undefined;
				spokenTimestampsRef.current.add(msg.timestamp);
			} else {
				chunker.reset();
				for (const sentence of chunker.push(finalText)) engine.enqueueSentence(sentence);
				for (const sentence of chunker.flush()) engine.enqueueSentence(sentence);
				spokenTimestampsRef.current.add(msg.timestamp);
			}
		}

		// 2. Check streaming assistant partial.
		if (streamingMsg !== undefined) {
			if (
				streamingMsg.timestamp !== baselineStreamTsRef.current &&
				!spokenTimestampsRef.current.has(streamingMsg.timestamp)
			) {
				if (activeStreamTsRef.current !== streamingMsg.timestamp) {
					if (activeStreamTsRef.current !== undefined) {
						for (const sentence of chunker.flush()) engine.enqueueSentence(sentence);
						spokenTimestampsRef.current.add(activeStreamTsRef.current);
					}
					activeStreamTsRef.current = streamingMsg.timestamp;
					chunker.reset();
				}
				const text = extractAssistantText(streamingMsg);
				if (text.length > 0) {
					for (const sentence of chunker.push(text)) engine.enqueueSentence(sentence);
				}
			}
		} else if (currentLive?.run === undefined && activeStreamTsRef.current !== undefined) {
			for (const sentence of chunker.flush()) engine.enqueueSentence(sentence);
			spokenTimestampsRef.current.add(activeStreamTsRef.current);
			activeStreamTsRef.current = undefined;
		}
	}, [view, engine]);

	const status: VoiceBarStatus = starting
		? "starting"
		: engineState === "speaking"
			? "speaking"
			: engineState === "hearing"
				? "hearing"
				: engineState === "transcribing"
					? "transcribing"
					: engineState === "muted"
						? "muted"
						: busy
							? "thinking"
							: "listening";

	const handleToggleMute = () => {
		const next = !muted;
		setMuted(next);
		engine.setMuted(next);
	};

	const handleInterrupt = () => {
		const shouldAbort = busyRef.current;
		engine.interruptPlayback();
		suppressCurrentStream();
		if (shouldAbort) {
			void convHeldRef.current?.can.stop?.abort(BACKGROUND_CONTEXT).catch(() => {});
		}
	};

	const handleExit = () => {
		engine.stop();
		void modePlainRef.current?.set({ active: false }, BACKGROUND_CONTEXT).catch(() => {});
		onExit();
	};

	return (
		<LiveVoiceBar
			muted={muted}
			notice={notice}
			onDismissNotice={() => setNotice(undefined)}
			onExit={handleExit}
			onInterrupt={handleInterrupt}
			onToggleMute={handleToggleMute}
			orbRef={orbRef}
			status={status}
		/>
	);
}

type LiveVoiceBarProps = {
	readonly status: VoiceBarStatus;
	readonly muted: boolean;
	readonly notice?: LiveVoiceFailure | undefined;
	readonly orbRef: RefObject<HTMLButtonElement | null>;
	readonly onInterrupt: () => void;
	readonly onToggleMute: () => void;
	readonly onExit: () => void;
	readonly onDismissNotice: () => void;
};

export function LiveVoiceBar({
	status,
	muted,
	notice,
	orbRef,
	onInterrupt,
	onToggleMute,
	onExit,
	onDismissNotice,
}: LiveVoiceBarProps) {
	const { t } = useMessages(messages);
	const canInterrupt = status === "speaking" || status === "thinking";
	return (
		<section aria-label={t("liveVoice")} aria-live="polite" className={styles.liveBar} data-voice-live={status}>
			<button
				aria-label={canInterrupt ? t("interrupt") : t(status)}
				className={styles.orbButton}
				data-state={status}
				onClick={onInterrupt}
				ref={orbRef}
				title={canInterrupt ? t("interrupt") : t(status)}
				type="button"
			>
				<span aria-hidden className={styles.orbRing} />
				<span aria-hidden className={styles.orb} />
			</button>
			<div className={styles.statusGroup}>
				<span className={styles.statusText}>{t(status)}</span>
				{notice !== undefined ? (
					<button className={styles.failure} onClick={onDismissNotice} type="button">
						{t(notice)}
					</button>
				) : null}
			</div>
			<div className={styles.liveControls}>
				<IconButton
					aria-label={t(muted ? "unmute" : "mute")}
					aria-pressed={muted}
					className={styles.touchButton}
					hierarchy="tertiary"
					onClick={onToggleMute}
					title={t(muted ? "unmute" : "mute")}
				>
					{muted ? <MicOffIcon /> : <MicIcon />}
				</IconButton>
				<IconButton
					aria-label={t("exitLiveVoice")}
					className={styles.touchButton}
					hierarchy="tertiary"
					onClick={onExit}
					title={t("exitLiveVoice")}
				>
					<CloseIcon />
				</IconButton>
			</div>
		</section>
	);
}
