// A machine's hardware, as Beszel measures it: its processor and graphics, temperatures, pools and drives.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import { DISK_FULL } from "./config.ts";
import type { Hardware } from "./contract.ts";
import styles from "./homelab.module.css";
import { messages } from "./messages.ts";
import { Bar, SignalDot } from "./parts.tsx";
import { isFailing } from "./status.ts";

/** A size as people say it: "8 TB", "24 GB". */
export function sizeOf(bytes: number): string {
	const [value, unit] =
		bytes >= 1e12 ? [bytes / 1e12, "TB"] : bytes >= 1e9 ? [bytes / 1e9, "GB"] : [bytes / 1e6, "MB"];
	return `${value < 10 ? Number(value.toFixed(1)) : Math.round(value)} ${unit}`;
}

/** The memory a machine is sold with: 64 GB, though its kernel counts in GiB and keeps a little. */
const memoryOf = (bytes: number) =>
	bytes < 2 ** 30 ? `${Math.round(bytes / 2 ** 20)} MB` : `${Math.round(bytes / 2 ** 30)} GB`;

export function HardwareTab({ hardware }: { readonly hardware: Hardware | undefined }) {
	const { t } = useMessages(messages);
	if (hardware === undefined) return <p className={styles.nothing}>{t("noHardware")}</p>;
	const { cpuModel, cores, memoryBytes, os, kernel, gpus, temperatures, pools, drives } = hardware;
	const facts = [
		[t("processor"), [cpuModel, cores === null ? "" : t("cores", cores)]],
		[t("memory"), [memoryBytes === null ? "" : memoryOf(memoryBytes)]],
		[t("system"), [os, kernel]],
	] as const;
	return (
		<div className={styles.hardware}>
			<dl className={styles.factList}>
				{facts.map(([term, words]) => {
					const known = words.filter((word) => word !== "");
					return known.length === 0 ? null : (
						<div key={term}>
							<dt>{term}</dt>
							<dd>{known.join(" · ")}</dd>
						</div>
					);
				})}
			</dl>
			<Group rows={gpus.length} title={t("graphics")}>
				{gpus.map((gpu, index) => (
					// Two cards of one model have one name.
					// biome-ignore lint/suspicious/noArrayIndexKey: a card's place is its only identity.
					<Row key={index} name={gpu.name} note={t("gpuNow", Math.round(gpu.usagePercent), Math.round(gpu.watts))}>
						<Share of={gpu.memoryBytes} size={memoryOf} used={gpu.memoryUsedBytes} />
					</Row>
				))}
			</Group>
			<Group rows={pools.length} title={t("pools")}>
				{pools.map((pool) => (
					<Row
						failing={isFailing(pool.health)}
						key={pool.name}
						name={pool.name}
						note={`${pool.kind} · ${pool.health}`}
					>
						<Share high={DISK_FULL} of={pool.bytes} used={pool.usedBytes} />
					</Row>
				))}
			</Group>
			<Group rows={drives.length} title={t("drives")}>
				{drives.map((drive) => (
					<Row
						failing={isFailing(drive.state)}
						key={drive.name}
						name={drive.model || drive.name}
						note={[drive.name, drive.state].filter(Boolean).join(" · ")}
					>
						<span className={styles.figures}>
							<span>{sizeOf(drive.bytes)}</span>
							<span>{drive.celsius === null ? "" : t("celsius", drive.celsius)}</span>
							<span>{drive.hours === null ? "" : t("years", (drive.hours / 8_766).toFixed(1))}</span>
						</span>
					</Row>
				))}
			</Group>
			<Group rows={temperatures.length} title={t("temperatures")}>
				<ul className={styles.tiles}>
					{temperatures.map(({ name, celsius }) => (
						<li key={name}>
							<b>{t("celsius", Math.round(celsius))}</b>
							{name}
						</li>
					))}
				</ul>
			</Group>
		</div>
	);
}

function Group({
	title,
	rows,
	children,
}: {
	readonly title: string;
	readonly rows: number;
	readonly children: ReactNode;
}) {
	return rows === 0 ? null : (
		<section aria-label={title}>
			<h3>{title}</h3>
			{children}
		</section>
	);
}

type RowProps = {
	readonly name: string;
	readonly note: string;
	readonly failing?: boolean;
	readonly children: ReactNode;
};

function Row({ name, note, failing, children }: RowProps) {
	return (
		<div className={styles.part}>
			{failing === undefined ? null : <SignalDot signal={failing ? "needs" : "fine"} />}
			<span className={styles.id}>
				<b>{name}</b>
				<span>{note}</span>
			</span>
			{children}
		</div>
	);
}

type ShareProps = {
	readonly used: number;
	readonly of: number;
	readonly high?: number;
	readonly size?: (bytes: number) => string;
};

/** How much of something is used, as a bar and in words. */
function Share({ used, of, high, size = sizeOf }: ShareProps) {
	const { t } = useMessages(messages);
	if (of <= 0) return null;
	const percent = (used / of) * 100;
	return (
		<span className={styles.share} data-high={high !== undefined && percent >= high}>
			<Bar value={percent} />
			<span>{t("usedOf", size(used), size(of))}</span>
		</span>
	);
}
