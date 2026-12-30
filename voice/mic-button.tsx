// The microphone beside Send: live hands-free voice mode inside a session, push-to-dictate everywhere else.
import { IconButton } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { CloseIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useRef, useState } from "react";
import { CheckIcon, MicIcon } from "./icons.tsx";
import { LiveVoiceEngine, LiveVoiceError, type LiveVoiceFailure } from "./live-voice.ts";
import { messages } from "./messages.ts";
import { stop } from "./player.ts";
import { type Failure, type Recording, RecordingFailure, record } from "./recorder.ts";
import styles from "./voice.module.css";
import { LiveVoiceSession } from "./voice-bar.tsx";

export function MicButton({ where, insert }: ComposerButtonProps) {
	if (where.session === undefined) {
		return <DictateButton insert={insert} />;
	}
	if (where.conversation !== undefined) {
		return <SessionMicControl conversation={where.conversation} session={where.session} />;
	}
	return <ResolveMainConversation session={where.session} />;
}

function ResolveMainConversation({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const resolved = useMainConversation(session);
	if (resolved.kind !== "ready") {
		return (
			<span className={styles.mic}>
				<IconButton aria-label={t("liveVoice")} disabled hierarchy="tertiary">
					<MicIcon />
				</IconButton>
			</span>
		);
	}
	return <SessionMicControl conversation={resolved.main} session={session} />;
}

type LiveControlState =
	| { readonly kind: "idle"; readonly failure?: LiveVoiceFailure }
	| { readonly kind: "live"; readonly engine: LiveVoiceEngine; readonly starting: boolean };

function SessionMicControl({
	session,
	conversation,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
}) {
	const { t } = useMessages(messages);
	const [state, setState] = useState<LiveControlState>({ kind: "idle" });
	const activeEngineRef = useRef<LiveVoiceEngine | undefined>(undefined);

	useEffect(() => {
		return () => {
			activeEngineRef.current?.stop();
			activeEngineRef.current = undefined;
		};
	}, []);

	const enterLiveVoice = () => {
		// Stop any Read Aloud playback so it doesn't bleed into the microphone.
		stop();
		const engine = new LiveVoiceEngine();
		activeEngineRef.current = engine;
		setState({ kind: "live", engine, starting: true });

		// Called directly inside the tap handler so iOS Safari unlocks AudioContext synchronously.
		void engine.start().then(
			() => {
				if (activeEngineRef.current !== engine) {
					engine.stop();
					return;
				}
				setState((prev) =>
					prev.kind === "live" && prev.engine === engine ? { kind: "live", engine, starting: false } : prev,
				);
			},
			(error: unknown) => {
				engine.stop();
				if (activeEngineRef.current !== engine) return;
				activeEngineRef.current = undefined;
				setState({
					kind: "idle",
					failure: error instanceof LiveVoiceError ? error.why : "notReached",
				});
			},
		);
	};

	const exitLiveVoice = () => {
		activeEngineRef.current?.stop();
		activeEngineRef.current = undefined;
		setState({ kind: "idle" });
	};

	if (state.kind === "live") {
		return (
			<LiveVoiceSession
				conversation={conversation}
				engine={state.engine}
				onExit={exitLiveVoice}
				session={session}
				starting={state.starting}
			/>
		);
	}

	return (
		<span className={styles.mic}>
			{state.failure !== undefined ? (
				<output>
					<button className={styles.failure} onClick={() => setState({ kind: "idle" })} type="button">
						{t(state.failure)}
					</button>
				</output>
			) : null}
			<IconButton aria-label={t("liveVoice")} hierarchy="tertiary" onClick={enterLiveVoice} title={t("liveVoice")}>
				<MicIcon />
			</IconButton>
		</span>
	);
}

type DictateState =
	| { readonly kind: "idle"; readonly failure?: Failure }
	| { readonly kind: "starting" }
	| { readonly kind: "recording"; readonly recording: Recording; readonly since: number }
	| { readonly kind: "writing" };

function DictateButton({ insert }: Pick<ComposerButtonProps, "insert">) {
	const { t } = useMessages(messages);
	const [state, setState] = useState<DictateState>({ kind: "idle" });
	// The message box went: the microphone is let go of, also when it is granted only then.
	const gone = useRef(false);
	const current = useRef<Recording>(undefined);
	useEffect(() => {
		gone.current = false;
		return () => {
			gone.current = true;
			current.current?.cancel();
		};
	}, []);
	const failed = (error: unknown) =>
		setState({ kind: "idle", failure: error instanceof RecordingFailure ? error.why : "notReached" });

	const start = async () => {
		// The voice would be recorded too.
		stop();
		setState({ kind: "starting" });
		try {
			const recording = await record();
			if (gone.current) return recording.cancel();
			current.current = recording;
			setState({ kind: "recording", recording, since: Date.now() });
		} catch (error) {
			failed(error);
		}
	};
	const finish = async (recording: Recording) => {
		current.current = undefined;
		setState({ kind: "writing" });
		try {
			insert(await recording.finish());
			setState({ kind: "idle" });
		} catch (error) {
			failed(error);
		}
	};

	if (state.kind === "recording") {
		const { recording, since } = state;
		return (
			<span className={styles.recording}>
				<IconButton
					aria-label={t("discard")}
					hierarchy="tertiary"
					onClick={() => {
						current.current = undefined;
						recording.cancel();
						setState({ kind: "idle" });
					}}
				>
					<CloseIcon />
				</IconButton>
				<Elapsed since={since} />
				<IconButton aria-label={t("finish")} hierarchy="tertiary" onClick={() => void finish(recording)}>
					<CheckIcon />
				</IconButton>
			</span>
		);
	}
	const busy = state.kind !== "idle";
	return (
		<span className={styles.mic}>
			{state.kind === "idle" && state.failure !== undefined ? (
				<output>
					<button className={styles.failure} onClick={() => setState({ kind: "idle" })} type="button">
						{t(state.failure)}
					</button>
				</output>
			) : null}
			{state.kind === "writing" ? <output>{t("writing")}</output> : null}
			<IconButton aria-label={t("dictate")} disabled={busy} hierarchy="tertiary" onClick={() => void start()}>
				<MicIcon />
			</IconButton>
		</span>
	);
}

/** How long it has recorded, beside a dot that beats. */
function Elapsed({ since }: { readonly since: number }) {
	const [now, setNow] = useState(since);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 500);
		return () => clearInterval(timer);
	}, []);
	const seconds = Math.max(0, Math.floor((now - since) / 1000));
	return (
		<span className={styles.elapsed}>
			{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
		</span>
	);
}
