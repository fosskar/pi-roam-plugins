// The machines: on the map, or as rows with their meters, services and what is wrong. A press on a row opens the
// machine's page; Ask puts it into the message.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { ComputerIcon } from "./computer-picture.tsx";
import { partOf } from "./config.ts";
import { DeviceLink } from "./console-links.tsx";
import type { Alert, Fleet, Hardware, Machine } from "./contract.ts";
import styles from "./homelab.module.css";
import { MachinesMap } from "./machines-map.tsx";
import { messages } from "./messages.ts";
import { Meters, Problems, Section, SignalDot, useHealthWord, useMachineLine } from "./parts.tsx";
import { grouped, statusOf } from "./status.ts";

export type MachinesProps = {
	readonly fleet: Fleet;
	readonly alerts: readonly Alert[];
	/** What Beszel measures, by machine. */
	readonly hardware: readonly Hardware[];
	readonly view: "map" | "list";
	/** The machines a chat's agent works on now. */
	readonly working: ReadonlySet<string>;
	readonly onOpen: (name: string) => void;
	readonly onAsk: (name: string) => void;
};

export function MachinesScreen(props: MachinesProps) {
	const { t } = useMessages(messages);
	if (props.fleet.machines.length === 0) return <p className={styles.nothing}>{t("noMachines")}</p>;
	return props.view === "map" ? <MachinesMap {...props} /> : <MachinesList {...props} />;
}

/** How many services a row names. */
const SERVICES = 2;

function MachinesList({ fleet, alerts, hardware, working, onOpen, onAsk }: MachinesProps) {
	const { t } = useMessages(messages);
	const status = (machine: Machine) => statusOf(machine, alerts, t("offline"));
	return grouped(fleet.machines).map(({ group, machines }) => {
		const count = (signal: string) => machines.filter((each) => status(each).signal === signal).length;
		return (
			<Section
				count={machines.length}
				key={group}
				summary={
					<>
						{count("needs") > 0 ? <em>{t("needYou", count("needs"))}</em> : null}
						{count("waits") > 0 ? <span>{t("canWaitCount", count("waits"))}</span> : null}
						{count("fine") > 0 ? <span>{t("fineCount", count("fine"))}</span> : null}
					</>
				}
				title={t(group)}
			>
				{machines.map((machine) => (
					<MachineRow
						fleet={fleet}
						hardware={hardware.find((each) => each.name === machine.name)}
						key={machine.name}
						machine={machine}
						onAsk={onAsk}
						onOpen={onOpen}
						status={status(machine)}
						working={working.has(machine.name)}
					/>
				))}
			</Section>
		);
	});
}

type MachineRowProps = Pick<MachinesProps, "fleet" | "onOpen" | "onAsk"> & {
	readonly machine: Machine;
	readonly status: ReturnType<typeof statusOf>;
	readonly working: boolean;
	readonly hardware: Hardware | undefined;
};

function MachineRow({ machine, hardware, status, working, fleet, onOpen, onAsk }: MachineRowProps) {
	const { t } = useMessages(messages);
	const word = useHealthWord();
	const line = useMachineLine();
	const checks = fleet.checks.filter((check) => check.host === machine.name);
	// A failing one is named first.
	const services = checks.toSorted((a, b) => Number(a.ok) - Number(b.ok)).slice(0, SERVICES);
	return (
		<div className={styles.row} data-homelab-machine={machine.name} data-part={partOf(machine.name) !== undefined}>
			<button className={styles.rowName} onClick={() => onOpen(machine.name)} type="button">
				<SignalDot signal={status.signal} />
				<ComputerIcon name={machine.name} />
				<span className={styles.id}>
					<b>{machine.name}</b>
					<span>
						{line(machine)}
						{machine.address === null ? null : ` · ${machine.address}`}
					</span>
				</span>
			</button>
			<Meters hardware={hardware} machine={machine} />
			<span className={styles.services}>
				{services.map((check) => (
					<span data-failing={!check.ok} key={check.key}>
						{check.name}
					</span>
				))}
				{checks.length > SERVICES ? <span>{t("moreServices", checks.length - SERVICES)}</span> : null}
			</span>
			{working ? (
				<span className={styles.atWork}>{t("agentAtWork")}</span>
			) : (
				<Problems status={status} word={status.signal === "off" ? word(machine) : undefined} />
			)}
			<span className={styles.rowActions}>
				<DeviceLink name={machine.name} />
				<button className={styles.ask} onClick={() => onAsk(machine.name)} type="button">
					{t("ask")}
				</button>
			</span>
		</div>
	);
}
