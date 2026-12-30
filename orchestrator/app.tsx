// One orchestrator session per project (and one for Global), with a single compact top bar and collapsible Subagents.
import { mayMake, PI_WORKSPACE, type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, SessionPresence, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	AddThing,
	ErrorLine,
	NotAvailable,
	useAction,
	useHeld,
	usePreHold,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { firstOffered, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import {
	MainConversationOf,
	type MainConversationTold,
	NOT_TOLD,
	useNearestDefaults,
} from "@earendil-works/pi-roam/v1/web/sessions";
import {
	AttachDrop,
	OpenConversationProvider,
	preHoldSessionComposer,
	SessionComposer,
	type SessionComposerHandle,
	Transcript,
	TranscriptDock,
	useMarkRead,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useRef, useState } from "react";
import { Activity } from "./activity.tsx";
import styles from "./app.module.css";

const ROOT_READ = ["children", "makes"] as const;
const CHILDREN = ["children"] as const;
const NO_READ = [] as const;
const MAKE_PROJECT = { kind: Project.name } as const;

type PlaceChoice = { readonly id: WorkspaceId; readonly name: string; readonly global?: true };

export function Orchestrator() {
	const [project, setProject] = useState<PlaceChoice>();
	const [making, setMaking] = useState(false);
	const root = useWorkspace(PI_WORKSPACE, ROOT_READ);
	const children = root.kind === "ready" ? root.held.data.children.rows : [];
	const projects = children.filter((row) => row.kind === Project.name && row.presence.kind === "present");
	const canMakeProject = root.kind === "ready" && mayMake(root.held.data.makes, Project);

	return (
		<main className={styles.app}>
			{project !== undefined ? (
				<ProjectChat key={project.id} onBack={() => setProject(undefined)} project={project} />
			) : (
				<section className={styles.projects}>
					<div className={styles.projectsHeader}>
						<h1>Projects</h1>
						{canMakeProject ? (
							<button className={styles.newProject} onClick={() => setMaking(true)} type="button">
								+ New project
							</button>
						) : null}
					</div>
					{root.kind === "loading" ? <p>Loading projects…</p> : null}
					{root.kind === "failed" ? <ErrorLine text={root.error} /> : null}
					<div className={styles.projectList}>
						<button onClick={() => setProject({ id: PI_WORKSPACE, name: "Global", global: true })} type="button">
							<strong>Global (default)</strong>
							<span>Open orchestrator →</span>
						</button>
						{projects.map((row) => (
							<button
								key={row.workspace}
								onClick={() => setProject({ id: row.workspace, name: row.name })}
								type="button"
							>
								<strong>{row.name}</strong>
								<span>Open orchestrator →</span>
							</button>
						))}
					</div>
					{making ? (
						<AddThing
							onAdded={() => setMaking(false)}
							onClose={() => setMaking(false)}
							start={MAKE_PROJECT}
							workspace={PI_WORKSPACE}
						/>
					) : null}
				</section>
			)}
		</main>
	);
}

function ProjectChat({ project, onBack }: { readonly project: PlaceChoice; readonly onBack: () => void }) {
	const place = useWorkspace(project.id, CHILDREN);
	const projectDefaults = useNearestDefaults(project.id);
	const globalDefaults = useNearestDefaults(PI_WORKSPACE);
	const offered = useSessionModels(project.id, "new");
	const model =
		(projectDefaults.kind === "ready" ? projectDefaults.defaults?.model : undefined) ??
		(globalDefaults.kind === "ready" ? globalDefaults.defaults?.model : undefined) ??
		firstOffered(offered.kind === "ready" ? offered.rows : undefined) ??
		null;
	const ready =
		projectDefaults.kind !== "loading" &&
		globalDefaults.kind !== "loading" &&
		(model !== null || offered.kind !== "loading");
	const action = useAction(place.kind === "ready" ? place.held : undefined);
	const rows = place.kind === "ready" ? place.held.data.children.rows : [];
	const orchestrators = rows.filter(
		(row) => row.kind === SessionWorkspace.name && row.name === "Orchestrator" && row.presence.kind === "present",
	);
	const [created, setCreated] = useState<SessionId>();
	const session = created ?? (orchestrators[0] !== undefined ? sessionOf(orchestrators[0].workspace) : undefined);
	const make = place.kind === "ready" ? place.held.can.make : undefined;
	const start = () => {
		if (make === undefined || !ready || session !== undefined) return;
		void action.run(async (ctx) => {
			const made = await make.makeWorkspace(
				{ kind: SessionWorkspace.name, name: "Orchestrator", input: model === null ? {} : { model } },
				ctx,
			);
			setCreated(sessionOf(made.workspace));
		});
	};
	return (
		<section className={styles.project}>
			{session === undefined ? (
				<div className={styles.simpleBar}>
					<button className={styles.back} onClick={onBack} type="button">
						<span aria-hidden="true">←</span>
						<strong>{project.name}</strong>
					</button>
				</div>
			) : null}
			<ErrorLine text={action.error} />
			{place.kind === "loading" ? <p className={styles.pad}>Loading project…</p> : null}
			{place.kind === "unavailable" ? <NotAvailable /> : null}
			{place.kind === "ready" && session === undefined ? (
				<div className={styles.empty}>
					<h2>One orchestrator for {project.name}</h2>
					<p>
						Start the orchestrator session for this {project.global ? "workspace" : "project"}. Ask it to delegate
						tasks to subagents — their live status and transcripts appear in Subagents above the chat.
					</p>
					<button disabled={make === undefined || !ready || action.pending} onClick={start} type="button">
						{action.pending ? "Starting…" : "Start orchestrator"}
					</button>
				</div>
			) : null}
			{session !== undefined ? (
				<Chat key={session} onBack={onBack} projectName={project.name} session={session} />
			) : null}
		</section>
	);
}

function Chat({
	session,
	projectName,
	onBack,
}: {
	readonly session: SessionId;
	readonly projectName: string;
	readonly onBack: () => void;
}) {
	const composer = useRef<SessionComposerHandle>(null);
	const [{ main, agent }, setTold] = useState<MainConversationTold>(NOT_TOLD);
	const [subagent, setSubagent] = useState<ConversationKey>();
	const active = subagent ?? main;
	const openConversation = useCallback(
		(conversation: ConversationKey) => setSubagent(conversation === main ? undefined : conversation),
		[main],
	);
	const feed = useHeld(
		AgentConversation,
		active === undefined ? undefined : { session, conversation: active },
		NO_READ,
	);
	const preHold = usePreHold();
	useEffect(() => {
		if (active !== undefined) preHoldSessionComposer(preHold, session, active);
	}, [preHold, session, active]);
	const writes = active !== undefined && feed.kind === "ready" && feed.held.can.send !== undefined;
	const { onShown, error } = useMarkRead(session);
	useHeld(SessionPresence, { session }, NO_READ);
	return (
		<OpenConversationProvider value={openConversation}>
			<AttachDrop to={composer}>
				<div className={styles.chatWrap}>
					<Activity active={active} onBack={onBack} projectName={projectName} session={session} />
					<div className={styles.chat}>
						<ErrorLine text={agent?.kind === "failed" ? agent.error : error} />
						<MainConversationOf onTold={setTold} session={session} />
						{agent?.kind === "unavailable" ? <NotAvailable /> : null}
						{subagent !== undefined ? (
							<div className={styles.subagentBar}>
								<span>Viewing subagent</span>
								<button onClick={() => setSubagent(undefined)} type="button">
									← Back to orchestrator
								</button>
							</div>
						) : null}
						<Transcript
							conversation={active}
							onPickModel={writes ? () => composer.current?.pickModel() : undefined}
							onQuote={writes ? (quote) => composer.current?.quote(quote) : undefined}
							onShown={subagent === undefined ? onShown : undefined}
							session={session}
						/>
						<TranscriptDock>
							{writes ? (
								<SessionComposer conversation={active} key={active} ref={composer} session={session} />
							) : null}
						</TranscriptDock>
					</div>
				</div>
			</AttachDrop>
		</OpenConversationProvider>
	);
}
