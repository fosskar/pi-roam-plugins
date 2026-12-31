// The section in the person's own settings: which voice reads, how fast, pause before sending, and a try.
import { Button } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";
import { PickRow, RowList, useHeld, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { Speech, type Voices } from "./contract.ts";
import { Voice } from "./hold.tsx";
import { messages } from "./messages.ts";
import { read, stop, usePlaying } from "./player.ts";

const SPEEDS = [0.8, 1, 1.2, 1.5] as const;
const PAUSES = [450, 600, 1000, 1500] as const;
const TRY = "fosskar.voice.try";

const formatPause = (ms: number): string =>
	ms % 100 === 0 ? `${(ms / 1000).toFixed(1)} s` : `${(ms / 1000).toFixed(2)} s`;

export function VoiceSettings() {
	const { t } = useMessages(messages);
	const [chosen, setChosen] = usePageSlot(Voice);
	const hold = useHeld(Speech, {}, []);
	const calls = hold.kind === "ready" ? hold.held.plain : undefined;
	const [voices, setVoices] = useState<Voices | "failed">();
	useEffect(() => {
		if (calls === undefined) return;
		let left = false;
		calls.voices({}, BACKGROUND_CONTEXT).then(
			(found) => left || setVoices(found),
			() => left || setVoices("failed"),
		);
		return () => {
			left = true;
		};
	}, [calls]);
	const playing = usePlaying(TRY);
	const on = playing === "loading" || playing === "speaking";
	const known = voices === undefined || voices === "failed" ? [chosen.voice] : [...voices.own, ...voices.presets];
	const names = known.includes(chosen.voice) ? known : [chosen.voice, ...known];
	const pauses: readonly number[] = (PAUSES as readonly number[]).includes(chosen.pauseMs)
		? PAUSES
		: [...PAUSES, chosen.pauseMs].sort((a, b) => a - b);
	return (
		<>
			<RowList>
				<PickRow
					description={t(voices === "failed" ? "notReached" : "voiceAbout")}
					label={t("voice")}
					onPick={(voice) => setChosen({ ...chosen, voice })}
					options={names.map((name) => ({ value: name, label: name[0]?.toUpperCase() + name.slice(1) }))}
					value={chosen.voice}
				/>
				<PickRow
					label={t("speed")}
					onPick={(speed) => setChosen({ ...chosen, speed: Number(speed) })}
					options={SPEEDS.map((speed) => ({ value: String(speed), label: `${speed}×` }))}
					value={String(chosen.speed)}
				/>
				<PickRow
					label={t("pauseBeforeSending")}
					onPick={(pause) => setChosen({ ...chosen, pauseMs: Number(pause) })}
					options={pauses.map((ms) => ({ value: String(ms), label: formatPause(ms) }))}
					value={String(chosen.pauseMs)}
				/>
			</RowList>
			<Button hierarchy="tertiary" onClick={() => (on ? stop() : void read(TRY, [t("tryText")]))}>
				{t(on ? "stop" : playing === "failed" ? "readFailed" : "try")}
			</Button>
		</>
	);
}
