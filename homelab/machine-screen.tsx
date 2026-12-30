// One machine's page: its picture on a lit stage with how it stands and its readings, then tabs: what needs you, its
// services, alerts and features. Nothing here changes it.
import { CopyButton } from "@earendil-works/elanor-react";
import { OpenInNewIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useId, useRef, useState } from "react";
import { AlertRows } from "./alerts-screen.tsx";
import { ComputerPicture } from "./computer-picture.tsx";
import { CPU_BUSY, DISK_FULL, deviceOf, inGrafana, MEMORY_FULL } from "./config.ts";
import { ConsoleLinks, DeviceLink } from "./console-links.tsx";
import type { Alert, Fleet, Hardware, Machine, MachineUpdate } from "./contract.ts";
import { HardwareTab } from "./hardware.tsx";
import styles from "./homelab.module.css";
import { grafanaOf } from "./machines-map.tsx";
import { messages } from "./messages.ts";
import { Bar, SignalDot, useHealthWord, useMachineLine } from "./parts.tsx";
import { isActive, isFailing, statusOf } from "./status.ts";
import { Changes, DeployButton } from "./updates-screen.tsx";

export type MachineScreenProps = {
	readonly name: string;
	readonly fleet: Fleet;
	readonly alerts: readonly Alert[];
	/** What Beszel measures of it. */
	readonly hardware: Hardware | undefined;
	readonly update: MachineUpdate | undefined;
	readonly onDeploy: ((names: readonly string[]) => void) | undefined;
	/** Whether a chat's agent works on it now. */
	readonly working: boolean;
	readonly onInvestigate: ((alert: Alert) => void) | undefined;
};

export function MachineScreen(props: MachineScreenProps) {
	const { name, fleet, alerts, hardware, update, working, onDeploy, onInvestigate } = props;
	const { t } = useMessages(messages);
	const [tab, setTab] = useState<(typeof TABS)[number]>("overview");
	const ids = useId();
	const tabRefs = useRef<Partial<Record<(typeof TABS)[number], HTMLButtonElement | null>>>({});
	const machine = fleet.machines.find((each) => each.name === name);
	if (machine === undefined)
		return <p className={styles.nothing}>{fleet.machines.length === 0 ? t("noMachines") : t("gone", name)}</p>;
	const own = alerts.filter((alert) => alert.machine === name);
	const active = own.filter(isActive);
	const checks = fleet.checks.filter((check) => check.host === name);
	const failing = checks.filter((check) => !check.ok);
	const broken = [
		...(hardware?.pools ?? [])
			.filter((pool) => isFailing(pool.health))
			.map((pool) => t("failingPart", pool.name, pool.health)),
		...(hardware?.drives ?? [])
			.filter((drive) => isFailing(drive.state))
			.map((drive) => t("failingPart", `${drive.model} (${drive.name})`, drive.state)),
	];
	const device = deviceOf(name);
	const counts = {
		overview: 0,
		hardware: 0,
		services: checks.length,
		alerts: own.length,
		features: machine.features.length,
	};
	const tabId = (each: (typeof TABS)[number]) => `${ids}-tab-${each}`;
	const tabLabelId = (each: (typeof TABS)[number]) => `${ids}-label-${each}`;
	const panelId = `${ids}-panel`;
	const moveTab = (next: (typeof TABS)[number]) => {
		setTab(next);
		tabRefs.current[next]?.focus();
	};
	return (
		<>
			<Stage alerts={alerts} hardware={hardware} machine={machine} working={working} />
			{device === undefined ? null : (
				<p className={styles.nothing}>{device.reachable ? null : t("notCheckedWhy")}</p>
			)}
			{device !== undefined ? null : (
				<>
					<div
						aria-label={name}
						className={styles.tabs}
						onKeyDown={(event) => {
							const index = TABS.indexOf(tab);
							if (event.key === "ArrowRight") {
								event.preventDefault();
								moveTab(TABS[(index + 1) % TABS.length]!);
							} else if (event.key === "ArrowLeft") {
								event.preventDefault();
								moveTab(TABS[(index - 1 + TABS.length) % TABS.length]!);
							} else if (event.key === "Home") {
								event.preventDefault();
								moveTab(TABS[0]);
							} else if (event.key === "End") {
								event.preventDefault();
								moveTab(TABS[TABS.length - 1]!);
							}
						}}
						role="tablist"
					>
						{TABS.map((each) => (
							<button
								aria-controls={panelId}
								aria-selected={tab === each}
								id={tabId(each)}
								key={each}
								onClick={() => setTab(each)}
								ref={(node) => {
									tabRefs.current[each] = node;
								}}
								role="tab"
								tabIndex={tab === each ? 0 : -1}
								type="button"
							>
								<span id={tabLabelId(each)}>{t(each)}</span>
								{counts[each] === 0 ? null : <small>{counts[each]}</small>}
							</button>
						))}
					</div>
					<div aria-labelledby={tabLabelId(tab)} className={styles.tabPanel} id={panelId} role="tabpanel">
						{tab === "overview" ? (
							<>
								{machine.failedUnits.map((unit) => (
									<div className={styles.fact} key={unit}>
										<SignalDot signal="needs" />
										<b>{t("failedUnit")}</b>
										<code>{unit}</code>
									</div>
								))}
								{broken.map((words) => (
									<div className={styles.fact} key={words}>
										<SignalDot signal="needs" />
										<b>{words}</b>
									</div>
								))}
								{failing.length === 0 ? null : <Services checks={failing} />}
								<AlertRows alerts={active} machines={fleet.machines} onInvestigate={onInvestigate} />
								{update?.state !== "behind" ? null : (
									<div className={styles.update}>
										<div className={styles.updateRow}>
											<b>
												{update.changes.length === 0
													? t("newerReady")
													: t("changesReady", update.changes.length)}
											</b>
											<DeployButton
												onDeploy={onDeploy === undefined ? undefined : () => onDeploy([name])}
												state={update.state}
												working={working}
											/>
										</div>
										<Changes update={update} />
									</div>
								)}
								{active.length + failing.length + broken.length + machine.failedUnits.length === 0 ? (
									<p className={styles.nothing}>{t("allFine")}</p>
								) : null}
							</>
						) : tab === "hardware" ? (
							<HardwareTab hardware={hardware} />
						) : tab === "services" ? (
							checks.length === 0 ? (
								<p className={styles.nothing}>{t("noServices")}</p>
							) : (
								<Services checks={checks} />
							)
						) : tab === "alerts" ? (
							own.length === 0 ? (
								<p className={styles.nothing}>{t("noAlertsHere")}</p>
							) : (
								<AlertRows alerts={own} machines={fleet.machines} onInvestigate={onInvestigate} />
							)
						) : machine.features.length === 0 ? (
							<p className={styles.nothing}>{t("noFeatures")}</p>
						) : (
							<p className={styles.features}>
								{machine.features.map((feature) => (
									<code key={feature}>{feature}</code>
								))}
							</p>
						)}
					</div>
				</>
			)}
		</>
	);
}

const TABS = ["overview", "hardware", "services", "alerts", "features"] as const;

/** Gatus' checks as tiles, the failing ones first. */
function Services({ checks }: { readonly checks: Fleet["checks"] }) {
	const { t } = useMessages(messages);
	return (
		<ul className={styles.tiles}>
			{checks
				.toSorted((a, b) => Number(a.ok) - Number(b.ok) || a.name.localeCompare(b.name))
				.map((check) => (
					<li key={check.key}>
						<SignalDot signal={check.ok ? "fine" : "needs"} />
						{check.name}
						{check.ok ? null : <em>{t("failing")}</em>}
					</li>
				))}
		</ul>
	);
}

function Stage({
	machine,
	alerts,
	hardware,
	working,
}: Pick<MachineScreenProps, "alerts" | "hardware" | "working"> & { readonly machine: Machine }) {
	const { t } = useMessages(messages);
	const word = useHealthWord();
	const line = useMachineLine();
	const status = statusOf(machine, alerts, t("offline"));
	const { uptimeSeconds: up, load, cpus, memoryUsedPercent: memory, diskUsedPercent: disk } = machine;
	const facts = [
		line(machine),
		machine.address,
		up === null ? null : up < 86_400 ? t("upHours", Math.floor(up / 3_600)) : t("upDays", Math.floor(up / 86_400)),
		load === null || cpus === null ? null : t("load", load.toFixed(2), cpus),
	].filter((fact) => fact !== null);
	const cpu = hardware?.cpuPercent ?? null;
	const measured = (machine.health === "up" || machine.health === "down") && inGrafana(machine.name);
	return (
		<div className={styles.stage}>
			<div className={styles.stagePicture}>
				<ComputerPicture name={machine.name} signal={status.signal} />
			</div>
			<div className={styles.stageWords}>
				<p className={styles.stageStatus} data-signal={status.signal}>
					<SignalDot signal={status.signal} />
					{status.problems[0] ?? word(machine)}
					{working ? <span className={styles.atWork}>{t("agentAtWork")}</span> : null}
				</p>
				<h2>{machine.name}</h2>
				<p className={styles.stageFacts}>
					{facts.map((fact) => (
						<span key={fact}>{fact}</span>
					))}
				</p>
				{memory === null && disk === null && cpu === null ? null : (
					<div className={styles.readings}>
						{cpu === null ? null : <Reading high={CPU_BUSY} label={t("cpu")} value={cpu} />}
						{memory === null ? null : <Reading high={MEMORY_FULL} label={t("memory")} value={memory} />}
						{disk === null ? null : <Reading high={DISK_FULL} label={t("fullestDisk")} value={disk} />}
					</div>
				)}
				<div className={styles.stageActions}>
					<DeviceLink name={machine.name} primary />
					<ConsoleLinks name={machine.name} />
					{measured ? (
						<a className={styles.button} href={grafanaOf(machine.name)} rel="noreferrer" target="_blank">
							{t("openGrafana")}
							<OpenInNewIcon />
						</a>
					) : null}
					{machine.clan ? <CopyButton value={`clan ssh ${machine.name}`}>{t("copySsh")}</CopyButton> : null}
				</div>
			</div>
		</div>
	);
}

type ReadingProps = { readonly label: string; readonly value: number; readonly high: number };

/** A reading in large figures, its bar marked where it gets high. */
function Reading({ label, value, high }: ReadingProps) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.reading} data-high={value >= high}>
			<h3>{label}</h3>
			<p>
				<b>{t("percent", Math.round(value))}</b> {t("inUse")}
			</p>
			<Bar mark={high} value={value} />
			<small>{t("highFrom", high)}</small>
		</div>
	);
}
