// The row under an answer with Read aloud after Copy: the built-in row, one piece longer.
import { IconButton } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { AnswerFootProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { StopIcon, VolumeIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import { read, stop, usePlaying } from "./player.ts";
import { pieces, speakable } from "./speakable.ts";
import styles from "./voice.module.css";

export function SpokenAnswerFoot(props: AnswerFootProps) {
	const { BuiltIn, answer, copy } = props;
	return (
		<BuiltIn
			{...props}
			copy={
				<>
					{copy}
					<ReadButton answer={answer} />
				</>
			}
		/>
	);
}

function ReadButton({ answer: { key, markdown } }: Pick<AnswerFootProps, "answer">) {
	const { t } = useMessages(messages);
	const state = usePlaying(key);
	const on = state === "loading" || state === "speaking";
	const label = t(on ? "stop" : state === "failed" ? "readFailed" : "read");
	return (
		<IconButton
			aria-label={label}
			className={styles.read}
			data-voice-read={state ?? "idle"}
			hierarchy="tertiary"
			onClick={() => (on ? stop() : void read(key, pieces(speakable(markdown, t("codeLeftOut")))))}
			title={label}
		>
			{on ? <StopIcon /> : <VolumeIcon />}
			{state === "failed" ? <span className={styles.failed}>{t("readFailed")}</span> : null}
		</IconButton>
	);
}
