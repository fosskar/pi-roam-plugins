// The small parts the map, the list and a machine's page share: a signal, a meter, a section's head, a machine's line.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import { CPU_BUSY, DISK_FULL, deviceOf, MEMORY_FULL } from "./config.ts";
import type { Hardware, Machine } from "./contract.ts";
import styles from "./homelab.module.css";
import { messages } from "./messages.ts";
import type { Signal, Status } from "./status.ts";

/** A status as a dot in a halo; a grey ring where nothing is measured. */
export function SignalDot({ signal }: { readonly signal: Signal }) {
	return <span aria-hidden="true" className={styles.signal} data-signal={signal} />;
}

/** The word for a machine's health. */
export function useHealthWord(): (machine: Machine) => string {
	const { t } = useMessages(messages);
	const words = { up: "online", down: "offline", unmonitored: "unmonitored", unknown: "unknown" } as const;
	return (machine) =>
		machine.class === "device" && machine.health !== "up"
			? t(machine.health === "down" ? "noAnswer" : "notChecked")
			: t(words[machine.health]);
}

/** What a machine is, in a few words: its system and role, or its class. */
export function useMachineLine(): (machine: Machine) => string {
	const { t } = useMessages(messages);
	return ({ name, class: system, profile }) => {
		const device = deviceOf(name);
		if (device?.of !== undefined) return t(device.kind === "bmc" ? "bmcOf" : "kvmOf", device.of);
		if (device !== undefined) return t("printer");
		return system === "openwrt" ? t("openwrt") : system === "device" ? t("device") : t("nixos", profile ?? "");
	};
}

/** Processor, memory and disk, each its word, a bar and its value; one nothing measures is left out. */
type MetersProps = { readonly machine: Machine; readonly hardware: Hardware | undefined };

export function Meters({ machine, hardware }: MetersProps) {
	const { t } = useMessages(messages);
	const { memoryUsedPercent: memory, diskUsedPercent: disk } = machine;
	const cpu = hardware?.cpuPercent ?? null;
	return (
		<span className={styles.meters}>
			{cpu === null ? null : <Meter high={CPU_BUSY} label={t("cpu")} value={cpu} />}
			{memory === null ? null : <Meter high={MEMORY_FULL} label={t("memory")} value={memory} />}
			{disk === null ? null : <Meter high={DISK_FULL} label={t("disk")} value={disk} />}
		</span>
	);
}

function Meter({ label, value, high }: { readonly label: string; readonly value: number; readonly high: number }) {
	const { t } = useMessages(messages);
	return (
		<span className={styles.meter} data-high={value >= high}>
			<span className={styles.meterLabel}>{label}</span>
			<Bar value={value} />
			<span className={styles.meterValue}>{t("percent", Math.round(value))}</span>
		</span>
	);
}

/** A share as a bar; the words beside it say it to a screen reader. */
export function Bar({ value, mark }: { readonly value: number; readonly mark?: number }) {
	return (
		<span aria-hidden="true" className={styles.bar}>
			<span style={{ inlineSize: `${Math.min(100, Math.max(0, value))}%` }} />
			{mark === undefined ? null : <i style={{ insetInlineStart: `${mark}%` }} />}
		</span>
	);
}

/** What is wrong with a machine, the worst first; `word` for one without a problem. */
type ProblemsProps = {
	readonly status: Status;
	/** What to say of a machine without a problem, where its dot alone isn't clear. */
	readonly word: string | undefined;
};

export function Problems({ status, word }: ProblemsProps) {
	const { t } = useMessages(messages);
	const [first, ...others] = status.problems;
	return (
		<span className={styles.problems} data-signal={status.signal}>
			{first === undefined ? word : <b>{first}</b>}
			{others.length === 0 ? null : <span>{others.length === 1 ? others[0] : t("more", others.length)}</span>}
		</span>
	);
}

export type SectionProps = {
	readonly title: string;
	readonly count?: number;
	/** The section in a few words, at its end. */
	readonly summary?: ReactNode;
	readonly children: ReactNode;
};

/** A section of the sheet: a band above it, its name in small capitals, its rows. */
export function Section({ title, count, summary, children }: SectionProps) {
	return (
		<section aria-label={title} className={styles.section}>
			<header className={styles.sectionHead}>
				<h2>{title}</h2>
				{count === undefined ? null : <span>{count}</span>}
				<span className={styles.summary}>{summary}</span>
			</header>
			{children}
		</section>
	);
}
