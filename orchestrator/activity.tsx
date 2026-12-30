import { NO_TIME, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import { TimeAgo, useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { useOpenConversation } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import styles from "./activity.module.css";

const READ = ["subagents"] as const;

function status(row: SubagentRow): string {
	switch (row.run.kind) {
		case "busy":
			return "Running";
		case "failed":
			return "Failed";
		case "stopped":
			return "Stopped";
		case "idle":
			return row.lastActivityAt === NO_TIME ? "Starting" : "Idle";
	}
}

function rank(row: SubagentRow): number {
	switch (row.run.kind) {
		case "busy":
			return 0;
		case "failed":
			return 1;
		case "idle":
			return 2;
		case "stopped":
			return 3;
	}
}

function summaryText(rows: readonly SubagentRow[]): string {
	if (rows.length === 0) return "0";
	const running = rows.filter((row) => row.run.kind === "busy").length;
	const failed = rows.filter((row) => row.run.kind === "failed").length;
	const parts: string[] = [];
	if (running > 0) parts.push(`${running} running`);
	if (failed > 0) parts.push(`${failed} failed`);
	const other = rows.length - running - failed;
	if (other > 0) parts.push(`${other} idle`);
	return parts.join(" · ");
}

export type ActivityBarProps = {
	readonly session: WorkspaceId;
	readonly projectName: string;
	readonly onBack: () => void;
	readonly active?: ConversationKey | undefined;
};

/** Single compact top bar for a project's orchestrator: back + project name on the left, collapsible Subagents on the right. */
export function Activity({ session, projectName, onBack, active }: ActivityBarProps) {
	const [openPanel, setOpenPanel] = useState(false);
	const hold = useSessionAgent(sessionOf(session), READ);
	const open = useOpenConversation();
	const rows =
		hold.kind === "ready"
			? hold.held.data.subagents.rows.toSorted((a, b) => rank(a) - rank(b) || b.lastActivityAt - a.lastActivityAt)
			: undefined;
	return (
		<div className={styles.wrap}>
			<div className={styles.bar}>
				<button className={styles.back} onClick={onBack} type="button">
					<span aria-hidden="true">←</span>
					<strong>{projectName}</strong>
				</button>
				<button
					aria-expanded={openPanel}
					className={styles.toggle}
					onClick={() => setOpenPanel((was) => !was)}
					type="button"
				>
					<span aria-hidden="true">{openPanel ? "▾" : "▸"}</span>
					<span>Subagents</span>
					{rows !== undefined ? <span className={styles.count}>{summaryText(rows)}</span> : null}
				</button>
			</div>
			{openPanel ? (
				<div className={styles.content}>
					{hold.kind === "loading" ? <output className={styles.note}>Loading subagents…</output> : null}
					{hold.kind === "unavailable" ? (
						<p className={styles.note}>Subagents unavailable for this session.</p>
					) : null}
					{hold.kind === "failed" ? (
						<p className={styles.note} role="alert">
							Could not load subagents.
						</p>
					) : null}
					{rows !== undefined && rows.length === 0 ? (
						<p className={styles.note}>No subagents yet. Ask the orchestrator to delegate a task.</p>
					) : null}
					{rows !== undefined && rows.length > 0 ? (
						<ul className={styles.list}>
							{rows.map((row) => (
								<li
									className={styles.row}
									data-active={active === row.conversation ? "" : undefined}
									key={row.conversation}
								>
									<div className={styles.heading}>
										{open !== undefined ? (
											<button
												className={styles.name}
												onClick={() => {
													open(row.conversation);
													setOpenPanel(false);
												}}
												type="button"
											>
												{row.name}
											</button>
										) : (
											<strong className={styles.label}>{row.name}</strong>
										)}
										<span className={styles.status} data-run={row.run.kind}>
											{status(row)}
										</span>
									</div>
									{row.lastActivityAt !== NO_TIME ? (
										<span className={styles.time}>
											<TimeAgo at={row.lastActivityAt} />
										</span>
									) : null}
								</li>
							))}
						</ul>
					) : null}
				</div>
			) : null}
		</div>
	);
}
