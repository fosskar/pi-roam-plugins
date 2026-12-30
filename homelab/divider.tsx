// The line between the agent and the homelab: dragged, or moved with the arrow keys, it sets how wide the agent is, kept
// on this device. A double click gives back the usual width.
import { useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { type PointerEvent, useEffect, useRef, useState } from "react";
import styles from "./homelab.module.css";
import { messages } from "./messages.ts";
import { AGENT_WIDTH, AgentWidth } from "./web-plugin.ts";

const clamped = (width: number) => Math.round(Math.min(AGENT_WIDTH.most, Math.max(AGENT_WIDTH.least, width)));

export type DividerProps = {
	readonly onDrag?: (width: number | undefined) => void;
};

export function Divider({ onDrag }: DividerProps = {}) {
	const { t } = useMessages(messages);
	const [saved, setSaved] = usePageSlot(AgentWidth);
	const [dragging, setDragging] = useState<number>();
	const active = useRef<AbortController>(undefined);
	useEffect(() => () => active.current?.abort(), []);
	const shown = dragging ?? saved;
	const drag = (event: PointerEvent<HTMLElement>) => {
		if (event.button !== 0) return;
		event.preventDefault();
		const handle = event.currentTarget;
		const from = event.clientX;
		const start = shown;
		let latest = start;
		active.current?.abort();
		const ending = new AbortController();
		active.current = ending;
		const on = { signal: ending.signal };
		handle.setPointerCapture(event.pointerId);
		handle.addEventListener(
			"pointermove",
			(now: globalThis.PointerEvent) => {
				latest = clamped(start + now.clientX - from);
				setDragging(latest);
				onDrag?.(latest);
			},
			on,
		);
		handle.addEventListener(
			"pointerup",
			() => {
				ending.abort();
				setDragging(undefined);
				onDrag?.(undefined);
				if (latest !== saved) setSaved(latest);
			},
			on,
		);
		handle.addEventListener(
			"pointercancel",
			() => {
				ending.abort();
				setDragging(undefined);
				onDrag?.(undefined);
			},
			on,
		);
	};
	return (
		// biome-ignore lint/a11y/useSemanticElements: an <hr> can't be a control; this is ARIA's window splitter.
		<div
			aria-label={t("agentWidth")}
			aria-orientation="vertical"
			aria-valuemax={AGENT_WIDTH.most}
			aria-valuemin={AGENT_WIDTH.least}
			aria-valuenow={shown}
			className={styles.divider}
			onDoubleClick={() => setSaved(AGENT_WIDTH.usual)}
			onKeyDown={(event) => {
				const by = event.key === "ArrowLeft" ? -20 : event.key === "ArrowRight" ? 20 : 0;
				if (by !== 0) setSaved(clamped(shown + by));
			}}
			onPointerDown={drag}
			role="separator"
			tabIndex={0}
		/>
	);
}
