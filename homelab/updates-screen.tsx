// The updates: what each server runs against nixfiles' main branch, what would change, and a press that has a chat
// deploy it. The deploy itself still waits for a yes there.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { useState } from "react";
import { ComputerIcon } from "./computer-picture.tsx";
import type { MachineUpdate, Updates } from "./contract.ts";
import styles from "./homelab.module.css";
import { messages } from "./messages.ts";
import { Section, SignalDot } from "./parts.tsx";
import type { Signal } from "./status.ts";

export type UpdatesProps = {
	readonly updates: Updates;
	readonly working: ReadonlySet<string>;
	/** Has a chat deploy these; `undefined` while none can start. */
	readonly onDeploy: ((names: readonly string[]) => void) | undefined;
	readonly onOpen: (name: string) => void;
};

/** The servers that can be deployed now. */
export const behind = (updates: Updates): readonly MachineUpdate[] =>
	updates.machines.filter(({ state }) => state === "behind");

export function UpdatesScreen({ updates, working, onDeploy, onOpen }: UpdatesProps) {
	const { t } = useMessages(messages);
	const ready = behind(updates).filter(({ name }) => !working.has(name));
	const { revision, subject, committedAt, machines } = updates;
	return (
		<>
			<div className={styles.updatesHead}>
				<span className={styles.id}>
					<b>{revision === "" ? t("updatesReading") : t("mainAt", revision.slice(0, 9))}</b>
					{revision === "" ? null : (
						<span>
							{subject} · <TimeAgo at={committedAt} />
						</span>
					)}
				</span>
				{ready.length < 2 ? null : (
					<button
						className={styles.button}
						data-primary=""
						disabled={onDeploy === undefined}
						onClick={() => onDeploy?.(ready.map(({ name }) => name))}
						type="button"
					>
						{t("deployAll", ready.length)}
					</button>
				)}
			</div>
			<Section count={machines.length} title={t("servers")}>
				{machines
					.toSorted((a, b) => RANK[a.state] - RANK[b.state])
					.map((update) => (
						<UpdateRow
							key={update.name}
							onDeploy={onDeploy === undefined ? undefined : () => onDeploy([update.name])}
							onOpen={() => onOpen(update.name)}
							update={update}
							working={working.has(update.name)}
						/>
					))}
			</Section>
		</>
	);
}

const SIGNAL: Readonly<Record<MachineUpdate["state"], Signal>> = {
	current: "fine",
	behind: "waits",
	building: "off",
	checking: "off",
	unreachable: "off",
};

/** What can be acted on first. */
const RANK: Readonly<Record<MachineUpdate["state"], number>> = {
	behind: 0,
	building: 1,
	checking: 1,
	current: 2,
	unreachable: 3,
};

/** How a machine stands against main, in a few words. */
function useUpdateWord(): (update: MachineUpdate) => string {
	const { t } = useMessages(messages);
	return ({ state, changes }) =>
		state === "behind"
			? changes.length === 0
				? t("newerReady")
				: t("changesReady", changes.length)
			: t(
					state === "current"
						? "upToDate"
						: state === "building"
							? "notBuilt"
							: state === "checking"
								? "updatesReading"
								: "cantReach",
				);
}

type RowProps = {
	readonly update: MachineUpdate;
	readonly working: boolean;
	readonly onDeploy: (() => void) | undefined;
	readonly onOpen: () => void;
};

function UpdateRow({ update, working, onDeploy, onOpen }: RowProps) {
	const { t } = useMessages(messages);
	const word = useUpdateWord();
	const { name, state, since } = update;
	return (
		<div className={styles.update} data-homelab-update={name}>
			<div className={styles.updateRow}>
				<button className={styles.updateName} onClick={onOpen} type="button">
					<SignalDot signal={SIGNAL[state]} />
					<ComputerIcon name={name} />
					<span className={styles.id}>
						<b>{name}</b>
						<span>
							{word(update)}
							{since === 0 ? null : (
								<>
									{" · "}
									{t("deployed")} <TimeAgo at={since} />
								</>
							)}
						</span>
					</span>
				</button>
				<DeployButton onDeploy={onDeploy} state={state} working={working} />
			</div>
			<Changes update={update} />
		</div>
	);
}

type DeployProps = Pick<RowProps, "onDeploy" | "working"> & { readonly state: MachineUpdate["state"] };

export function DeployButton({ state, working, onDeploy }: DeployProps) {
	const { t } = useMessages(messages);
	if (working) return <span className={styles.atWork}>{t("agentAtWork")}</span>;
	if (state !== "behind") return null;
	return (
		<button className={styles.button} disabled={onDeploy === undefined} onClick={onDeploy} type="button">
			{t("deploy")}
		</button>
	);
}

/** How many changes show before the rest is asked for. */
const SHOWN = 6;

/** What would change, the kernel and the machine's own services first. */
export function Changes({ update: { changes } }: { readonly update: MachineUpdate }) {
	const { t } = useMessages(messages);
	const [all, setAll] = useState(false);
	if (changes.length === 0) return null;
	return (
		<div className={styles.changes}>
			<ul>
				{(all ? changes : changes.slice(0, SHOWN)).map(({ name, from, to }) => (
					<li key={name}>
						<b>{name}</b>
						<span>{t("fromTo", from, to)}</span>
					</li>
				))}
			</ul>
			{changes.length <= SHOWN ? null : (
				<button aria-expanded={all} onClick={() => setAll(!all)} type="button">
					{all ? t("showFewer") : t("showAll", changes.length)}
				</button>
			)}
		</div>
	);
}
