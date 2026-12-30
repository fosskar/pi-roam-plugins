// The agent beside the homelab: one column, the same message box from the first message on. An empty one says what the
// agent does and offers a few starts; a chat is Pi's transcript with what waits for a yes above the box. Ask on a
// machine puts its name into the message being written, whichever chat shows.
import { type Context, type SessionId, uuidv7, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { AgentConversation, SessionPresence } from "@earendil-works/pi-roam/v1/sessions";
import {
	AddIcon,
	CloseIcon,
	EditIcon,
	ErrorLine,
	HistoryIcon,
	NotAvailable,
	OpenInNewIcon,
	Popover,
	TerminalIcon,
	useHeld,
	useLinks,
	useMessages,
	usePopup,
	usePreHold,
	VisibilityIcon,
} from "@earendil-works/pi-roam/v1/web";
import { ModelPicker } from "@earendil-works/pi-roam/v1/web/providers";
import {
	MainConversationOf,
	type MainConversationTold,
	markOf,
	NOT_TOLD,
	reasonOf,
	SessionMark,
	TimeAgo,
} from "@earendil-works/pi-roam/v1/web/sessions";
import {
	AttachDrop,
	Composer,
	type ComposerHandle,
	type HandOver,
	preHoldSessionComposer,
	type SendHow,
	SessionComposer,
	type SessionComposerHandle,
	Transcript,
	TranscriptColumn,
	TranscriptDock,
	useMarkRead,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { DockedProvider, useWaiting, Waiting } from "./change-request.tsx";
import { type ChatRow, type Chats, naming } from "./chats.tsx";
import { deviceOf } from "./config.ts";
import { type Alert, MachineMention, type Room } from "./contract.ts";
import styles from "./homelab.module.css";
import { messages } from "./messages.ts";
import { needing, shortName, waiting } from "./status.ts";

/** A machine whose Ask was pressed, until its name is in the message; `press` tells two presses apart. */
export type Asked = { readonly machine: string; readonly press: number };

export type AgentPaneProps = {
	readonly session: SessionId | null;
	readonly room: Room;
	readonly roomError: string | undefined;
	readonly chats: Chats;
	readonly alerts: readonly Alert[];
	/** The machine whose page shows. */
	readonly machine: string | undefined;
	readonly asked: Asked | undefined;
	readonly onAsked: () => void;
	readonly onInvestigate: ((alert: Alert) => void) | undefined;
	readonly onSession: (session: SessionId | null) => void;
	/** Closes the pane where it lies over the homelab (a phone). */
	readonly onClose: () => void;
};

export function AgentPane(props: AgentPaneProps) {
	const { session, room, roomError, chats, onSession, onClose } = props;
	const { t } = useMessages(messages);
	const links = useLinks();
	const name = chats.rows.find((row) => row.session === session)?.name;
	return (
		<section aria-label={t("agent")} className={styles.agent}>
			<header className={styles.agentHead}>
				<span className={styles.agentTitle}>{session === null ? t("agent") : (name ?? t("agent"))}</span>
				{session === null ? null : (
					<>
						<IconAction
							label={t("openInCoding")}
							onClick={() =>
								links.open({ kind: "workspace", workspace: session }, { kind: "app", app: CodingApp })
							}
						>
							<OpenInNewIcon />
						</IconAction>
						<IconAction label={t("newChat")} onClick={() => onSession(null)}>
							<AddIcon />
						</IconAction>
					</>
				)}
				{chats.rows.length === 0 ? null : <History current={session} onPick={onSession} rows={chats.rows} />}
				<IconAction className={styles.phoneOnly} label={t("closeChat")} onClick={onClose}>
					<CloseIcon />
				</IconAction>
			</header>
			<ErrorLine text={roomError} />
			{chats.status}
			{session !== null ? (
				<Chat key={session} {...props} session={session} />
			) : room.workspace === "" ? null : (
				<NewChat {...props} place={room.workspace} />
			)}
		</section>
	);
}

type IconActionProps = {
	readonly label: string;
	readonly onClick: () => void;
	readonly className?: string | undefined;
	readonly children: ReactNode;
};

function IconAction({ label, onClick, className, children }: IconActionProps) {
	return (
		<button
			aria-label={label}
			className={className === undefined ? styles.quiet : `${styles.quiet} ${className}`}
			onClick={onClick}
			title={label}
			type="button"
		>
			{children}
		</button>
	);
}

type HistoryProps = {
	readonly rows: readonly ChatRow[];
	readonly current: SessionId | null;
	readonly onPick: (session: SessionId) => void;
};

/** The chats before this one. */
function History({ rows, current, onPick }: HistoryProps) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	return (
		<Popover.Root {...popup}>
			<Popover.Trigger
				render={<button aria-label={t("history")} className={styles.quiet} title={t("history")} type="button" />}
			>
				<HistoryIcon />
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="end" sideOffset={6}>
					<Popover.Popup aria-label={t("history")}>
						<div className={styles.history}>
							{rows.map(({ session, name, row, at }) => (
								<button
									aria-current={session === current ? "true" : undefined}
									key={session}
									onClick={() => {
										popup.onOpenChange(false);
										onPick(session);
									}}
									type="button"
								>
									<span>{name}</span>
									<SessionMark reason={reasonOf(row)} status={markOf(row)} />
									<TimeAgo at={at} />
								</button>
							))}
						</div>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** Puts an asked machine into the message once the box is there to take it. */
function useAsked(
	{ asked, onAsked, room }: Pick<AgentPaneProps, "asked" | "onAsked" | "room">,
	composer: RefObject<ComposerHandle | null>,
	ready: boolean,
) {
	const taken = useRef(0);
	useEffect(() => {
		if (asked === undefined || !ready || composer.current === null || taken.current === asked.press) return;
		taken.current = asked.press;
		const { machine } = asked;
		composer.current.insert([
			{
				kind: "mention",
				id: uuidv7(),
				label: machine,
				type: MachineMention.name,
				subject: { workspace: room.workspace, desk: room.desk, machine },
			},
		]);
		onAsked();
	}, [asked, onAsked, room, composer, ready]);
}

type Suggestion = { readonly key: string; readonly words: string; readonly urgent?: boolean; readonly run: () => void };

function NewChat(props: AgentPaneProps & { readonly place: WorkspaceId }) {
	const { place, room, chats, alerts, machine, onInvestigate, onSession } = props;
	const { t } = useMessages(messages);
	const composer = useRef<ComposerHandle>(null);
	useAsked(props, composer, true);
	const where = useMemo(() => ({ workspace: place }), [place]);
	const { make, start, models, model, setModel } = chats;
	const send = async (_parts: unknown, _how: SendHow, context: Context, handOver?: HandOver) => {
		if (make === undefined) throw new Error(t("loading"));
		const session = await make(undefined, context);
		handOver?.(session);
		onSession(session);
	};
	const footer = useMemo(
		() => (
			<ModelPicker
				addProvidersAt={place}
				models={models.kind === "ready" ? models.rows : undefined}
				onChange={setModel}
				value={model}
				variant="ghost"
			/>
		),
		[place, models, model, setModel],
	);
	const own = machine === undefined ? alerts : alerts.filter((alert) => alert.machine === machine);
	const about = (
		key: "suggestHealth" | "suggestReachable" | "suggestLogs" | "suggestDisk",
		name: string,
	): Suggestion => ({
		key,
		words: t(key),
		run: () => start?.({ name: `${name}: ${t(key)}`, parts: [naming(room, name), `: ${t(key)}`] }),
	});
	const question = (words: string): Suggestion => ({
		key: words,
		words,
		run: () => start?.({ name: words, parts: [words] }),
	});
	const suggestions: readonly Suggestion[] = [
		...needing(own)
			.slice(0, 4)
			.map((alert) => ({
				key: alert.id,
				words: alert.machine === "" ? shortName(alert) : t("suggestAlert", shortName(alert), alert.machine),
				urgent: true,
				run: () => onInvestigate?.(alert),
			})),
		...(machine === undefined
			? [question(t("suggestAttention")), ...(waiting(own).length > 0 ? [question(t("suggestReboots"))] : [])]
			: deviceOf(machine) !== undefined
				? [about("suggestReachable", machine)]
				: [about("suggestHealth", machine), about("suggestLogs", machine), about("suggestDisk", machine)]),
	];
	return (
		<AttachDrop to={composer}>
			<div className={styles.chat}>
				<div className={styles.hello}>
					<h2>{machine === undefined ? t("hello") : t("helloAbout", machine)}</h2>
					<p>{t("intro")}</p>
					<ul className={styles.rules}>
						<Rule icon={<VisibilityIcon />}>{t("ruleRead")}</Rule>
						<Rule icon={<EditIcon />}>{t("ruleAsk")}</Rule>
						<Rule icon={<TerminalIcon />}>{t("ruleHere")}</Rule>
					</ul>
					<div className={styles.suggestions}>
						{suggestions.map(({ key, words, urgent, run }) => (
							<button
								className={styles.suggestion}
								data-urgent={urgent}
								disabled={start === undefined}
								key={key}
								onClick={run}
								type="button"
							>
								{words}
							</button>
						))}
					</div>
				</div>
				<TranscriptColumn>
					<div className={styles.newDock}>
						<Composer
							draft="fosskar.homelab/new"
							footer={footer}
							placeholder={t("placeholder")}
							ref={composer}
							send={send}
							where={where}
						/>
					</div>
				</TranscriptColumn>
			</div>
		</AttachDrop>
	);
}

function Rule({ icon, children }: { readonly icon: ReactNode; readonly children: ReactNode }) {
	return (
		<li>
			{icon}
			{children}
		</li>
	);
}

const NO_READ = [] as const;

/** One chat: Pi's transcript, what waits for a yes, and Pi's message box. */
function Chat(props: AgentPaneProps & { readonly session: SessionId }) {
	const { session } = props;
	const composer = useRef<SessionComposerHandle>(null);
	const [{ main, agent }, setTold] = useState<MainConversationTold>(NOT_TOLD);
	const feed = useHeld(AgentConversation, main === undefined ? undefined : { session, conversation: main }, NO_READ);
	const preHold = usePreHold();
	useEffect(() => {
		if (main !== undefined) preHoldSessionComposer(preHold, session, main);
	}, [preHold, session, main]);
	const writes = main !== undefined && feed.kind === "ready" && feed.held.can.send !== undefined;
	const { onShown, error } = useMarkRead(session);
	useHeld(SessionPresence, { session }, NO_READ);
	useAsked(props, composer, writes);
	const request = useWaiting(session);
	const docked = useMemo(() => ({ request, here: false }), [request]);
	return (
		<AttachDrop to={composer}>
			<div className={styles.chat}>
				<ErrorLine text={agent?.kind === "failed" ? agent.error : error} />
				<MainConversationOf onTold={setTold} session={session} />
				{agent?.kind === "unavailable" ? <NotAvailable /> : null}
				<DockedProvider value={docked}>
					<Transcript
						conversation={main}
						onPickModel={writes ? () => composer.current?.pickModel() : undefined}
						onQuote={writes ? (quote) => composer.current?.quote(quote) : undefined}
						onShown={onShown}
						session={session}
					/>
				</DockedProvider>
				<TranscriptDock>
					{request === undefined ? null : <Waiting key={request} request={request} />}
					{writes ? <SessionComposer conversation={main} key={main} ref={composer} session={session} /> : null}
				</TranscriptDock>
			</div>
		</AttachDrop>
	);
}
