// The alerts: what needs you, what can wait, and what resolved; and the rows a machine's page shows of its own.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { ComputerIcon } from "./computer-picture.tsx";
import type { Alert, Machine } from "./contract.ts";
import styles from "./homelab.module.css";
import { messages } from "./messages.ts";
import { Section, SignalDot } from "./parts.tsx";
import { isActive, needing, shortName, waiting } from "./status.ts";

type Rows = {
	readonly alerts: readonly Alert[];
	readonly machines: readonly Machine[];
	readonly onInvestigate: ((alert: Alert) => void) | undefined;
	readonly onOpen?: (name: string) => void;
};

export function AlertsScreen({ alerts, ...rest }: Rows) {
	const { t } = useMessages(messages);
	const now = needing(alerts);
	const later = waiting(alerts);
	const resolved = alerts.filter((alert) => !isActive(alert));
	return (
		<>
			<Section count={now.length} title={t("needsYou")}>
				{now.length === 0 ? (
					<p className={styles.nothing}>{t("nothingNeedsYou")}</p>
				) : (
					<AlertRows alerts={now} {...rest} />
				)}
			</Section>
			{later.length === 0 ? null : (
				<Section count={later.length} title={t("canWait")}>
					<AlertRows alerts={later} {...rest} />
				</Section>
			)}
			<Section count={resolved.length} title={t("resolved")}>
				{resolved.length === 0 ? (
					<p className={styles.nothing}>{t("noResolved")}</p>
				) : (
					<AlertRows alerts={resolved} {...rest} />
				)}
			</Section>
		</>
	);
}

/** Labels that only repeat the machine. */
const MACHINE_LABELS = ["machine", "host", "_HOSTNAME"];

export function AlertRows({ alerts, machines, onInvestigate, onOpen }: Rows) {
	const { t } = useMessages(messages);
	const signalOf = (alert: Alert) => (!isActive(alert) ? "off" : needing([alert]).length > 0 ? "needs" : "waits");
	const rank = { needs: 0, waits: 1, off: 2 } as const;
	const sorted = alerts.toSorted(
		(a, b) => rank[signalOf(a)] - rank[signalOf(b)] || (b.resolvedAt || b.startedAt) - (a.resolvedAt || a.startedAt),
	);
	return sorted.map((alert) => {
		const machine = machines.find((each) => each.name === alert.machine);
		const labels = alert.labels.filter(({ name }) => !MACHINE_LABELS.includes(name));
		const name = (
			<>
				<SignalDot signal={signalOf(alert)} />
				<ComputerIcon name={alert.machine} />
				<span className={styles.id}>
					<b>{shortName(alert)}</b>
					<span>
						{alert.machine === "" ? null : `${alert.machine} · `}
						<TimeAgo at={isActive(alert) ? alert.startedAt : alert.resolvedAt} />
						{alert.times > 1 ? ` · ${t("firedTimes", alert.times)}` : null}
					</span>
				</span>
			</>
		);
		return (
			<div className={`${styles.row} ${styles.alertRow}`} data-homelab-alert={alert.id} key={alert.id}>
				{machine === undefined || onOpen === undefined ? (
					<span className={styles.rowName}>{name}</span>
				) : (
					<button className={styles.rowName} onClick={() => onOpen(machine.name)} type="button">
						{name}
					</button>
				)}
				<span className={styles.details}>
					<span>{alert.summary || alert.description}</span>
					<span className={styles.labels}>
						{labels.map((label) => (
							<code key={label.name}>
								<span>{label.name}</span> {label.value}
							</code>
						))}
					</span>
				</span>
				<button
					className={styles.ask}
					disabled={onInvestigate === undefined}
					onClick={() => onInvestigate?.(alert)}
					type="button"
				>
					{t("investigate")}
				</button>
			</div>
		);
	});
}
