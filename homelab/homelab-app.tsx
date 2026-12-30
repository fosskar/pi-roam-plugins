// The Homelab app, after Agave's: the agent at the left, a rail of the app's views, and the sheet showing the machines
// (a map or a list), one machine, or the alerts. It draws the one fleet of the Pi wherever it is opened.
import { idOf, PI_WORKSPACE, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	type AppProps,
	ChatBubbleIcon,
	ErrorLine,
	type Held,
	InboxIcon,
	ComputerIcon as MachinesIcon,
	PublishedWithChangesIcon,
	RefreshIcon,
	useAction,
	useMessages,
	useNarrowViewport,
	usePageSlot,
	useThing,
	useThings,
	useWorkspace,
	type ViewRoute,
} from "@earendil-works/pi-roam/v1/web";
import { markOf } from "@earendil-works/pi-roam/v1/web/sessions";
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { AgentPane, type Asked } from "./agent-pane.tsx";
import { AlertsScreen } from "./alerts-screen.tsx";
import { type ChatRow, naming, useChats, useRoom } from "./chats.tsx";
import { THEME } from "./config.ts";
import { type Alert, type Fleet, FleetKind, type Source } from "./contract.ts";
import { Divider } from "./divider.tsx";
import styles from "./homelab.module.css";
import { MachineScreen } from "./machine-screen.tsx";
import { MachinesScreen } from "./machines-screen.tsx";
import { messages } from "./messages.ts";
import type { Screen } from "./route.ts";
import { needing, shortName } from "./status.ts";
import theme from "./theme.module.css";
import { behind, UpdatesScreen } from "./updates-screen.tsx";
import { AgentWidth, ChatSlot, PhoneView } from "./web-plugin.ts";

const INFO = ["info"] as const;
const FLEET = ["fleet", "alerts", "room", "beszel", "updates"] as const;

export function HomelabAppView({ route }: AppProps<Screen>) {
	const { t } = useMessages(messages);
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	if (pi.kind === "ready") return <FleetAt pi={pi.held.data.info.workspace} route={route} />;
	return (
		<Waiting>
			{pi.kind === "failed" ? <ErrorLine text={pi.error} /> : t(pi.kind === "loading" ? "loading" : "notAvailable")}
		</Waiting>
	);
}

function Waiting({ children }: { readonly children: ReactNode }) {
	return (
		<div className={APP}>
			<div className={styles.nothing}>{children}</div>
		</div>
	);
}

/** Finds the fleet thing at Pi `pi` and draws it. */
function FleetAt({ pi, route }: { readonly pi: WorkspaceId; readonly route: ViewRoute<Screen> }) {
	const { t } = useMessages(messages);
	const list = useThings(pi, { kind: FleetKind });
	const thing = list.kind === "ready" ? list.rows.map((row) => idOf(FleetKind, row)).find(Boolean) : undefined;
	const hold = useThing(FleetKind, pi, thing, FLEET);
	if (hold.kind === "ready") return <Homelab held={hold.held} route={route} />;
	const error = list.kind === "failed" ? list.error : hold.kind === "failed" ? hold.error : undefined;
	const refused = list.kind === "unavailable" || hold.kind === "unavailable";
	return (
		<Waiting>{error === undefined ? t(refused ? "notAvailable" : "loading") : <ErrorLine text={error} />}</Waiting>
	);
}

type HomelabProps = {
	readonly held: Held<typeof FleetKind.contract, typeof FLEET>;
	readonly route: ViewRoute<Screen>;
};

function Homelab({ held, route }: HomelabProps) {
	const { t } = useMessages(messages);
	const { fleet, alerts, room, beszel, updates } = held.data;
	const [session, setSession] = usePageSlot(ChatSlot);
	const [pickedNew, setPickedNew] = useState(false);
	const pickSession = (next: SessionId | null) => {
		setPickedNew(next === null);
		setSession(next);
	};
	const [asked, setAsked] = useState<Asked>();
	// Whether a phone shows the agent, which lies over the homelab there.
	const [chatting, setChatting] = useState(false);
	const roomError = useRoom(held);
	const chats = useChats(room, session, pickSession);
	useEffect(() => {
		if (session === null && !pickedNew && chats.preferred !== undefined) setSession(chats.preferred);
	}, [session, pickedNew, chats.preferred, setSession]);
	const screen = route.value;
	const { start } = chats;
	const investigate =
		start === undefined
			? undefined
			: (alert: Alert) => {
					const where = alert.machine === "" ? [] : [" on ", naming(room, alert.machine)];
					setChatting(true);
					start({
						name: alert.machine === "" ? shortName(alert) : t("suggestAlert", shortName(alert), alert.machine),
						parts: [t("investigateAlert", shortName(alert)), ...where, "."],
					});
				};
	const deploy =
		start === undefined
			? undefined
			: (names: readonly string[]) => {
					setChatting(true);
					start({
						name: t("deployName", names.join(", ")),
						parts: [
							t("deployStart"),
							...names.flatMap((name, index) => [index === 0 ? " " : ", ", naming(room, name)]),
							t("deployEnd"),
						],
					});
				};
	const ask = (machine: string) => {
		setAsked({ machine, press: performance.now() });
		setChatting(true);
	};
	// A machine's page lies over what it was opened from, which stays as it was.
	const [base, setBase] = useState<Base>(screen.kind === "machine" ? MAP : screen);
	if (screen.kind !== "machine" && !isSame(screen, base)) setBase(screen);
	const onTop = screen.kind === "machine" ? screen.name : undefined;
	const drawn = useLeaving(onTop);
	const working = useMemo(() => workedOn(chats.rows, fleet.machines), [chats.rows, fleet.machines]);
	const [width] = usePageSlot(AgentWidth);
	const [dragWidth, setDragWidth] = useState<number>();
	const narrow = useNarrowViewport();
	const phoneChat = narrow && chatting;
	useEffect(() => {
		if (!phoneChat) return;
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape" && !event.defaultPrevented) setChatting(false);
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [phoneChat]);
	const [phoneView] = usePageSlot(PhoneView);
	const open = (name: string) => route.go({ kind: "machine", name });
	return (
		<div
			className={APP}
			data-chatting={chatting}
			style={{ "--agent-width": `${dragWidth ?? width}px` } as CSSProperties}
		>
			<Rail
				behind={behind(updates).length}
				inert={phoneChat}
				need={needing(alerts).length}
				onChat={() => setChatting(true)}
				onGo={(to) => {
					setChatting(false);
					route.go(to);
				}}
				screen={screen}
			/>
			<AgentPane
				alerts={alerts}
				asked={asked}
				chats={chats}
				machine={screen.kind === "machine" ? screen.name : undefined}
				onAsked={() => setAsked(undefined)}
				onClose={() => setChatting(false)}
				onInvestigate={investigate}
				onSession={pickSession}
				room={room}
				roomError={roomError}
				session={session}
			/>
			<Divider onDrag={setDragWidth} />
			<main className={styles.sheet} inert={phoneChat}>
				<Head base={base} held={held} onAsk={ask} route={route} />
				<Unreachable sources={{ ...fleet.sources, beszel: beszel.source, updates: updates.source }} />
				<div className={styles.layers}>
					<div
						className={styles.layer}
						data-under={onTop !== undefined}
						inert={onTop !== undefined}
						key={base.kind}
					>
						{base.kind === "machines" ? (
							<MachinesScreen
								alerts={alerts}
								hardware={beszel.hosts}
								fleet={fleet}
								onAsk={ask}
								onOpen={open}
								view={narrow ? phoneView : base.view}
								working={working}
							/>
						) : base.kind === "updates" ? (
							<UpdatesScreen onDeploy={deploy} onOpen={open} updates={updates} working={working} />
						) : (
							<AlertsScreen
								alerts={alerts}
								machines={fleet.machines}
								onInvestigate={investigate}
								onOpen={open}
							/>
						)}
					</div>
					{drawn === undefined ? null : (
						<PageOnTop key={drawn} leaving={onTop === undefined} onClose={() => route.go(base)}>
							<MachineScreen
								alerts={alerts}
								fleet={fleet}
								hardware={beszel.hosts.find((host) => host.name === drawn)}
								name={drawn}
								onDeploy={deploy}
								update={updates.machines.find((each) => each.name === drawn)}
								onInvestigate={investigate}
								working={working.has(drawn)}
							/>
						</PageOnTop>
					)}
				</div>
			</main>
		</div>
	);
}

/** What a machine's page lies over. */
type Base = Exclude<Screen, { kind: "machine" }>;

const viewOf = (screen: Base) => (screen.kind === "machines" ? screen.view : undefined);
const isSame = (a: Base, b: Base) => a.kind === b.kind && viewOf(a) === viewOf(b);

const APP = `${styles.app} ${THEME === "grey-teal" ? theme.greyTeal : theme.piJade}`;

const MAP: Base = { kind: "machines", view: "map" };
const LIST: Base = { kind: "machines", view: "list" };

/** How long a page takes to leave (`homelab.module.css`, `.onTop`). */
const LEAVING_MS = 220;

/** `shown`, and for a moment after it goes what it was, so it can leave. */
function useLeaving(shown: string | undefined): string | undefined {
	const [last, setLast] = useState(shown);
	if (shown !== undefined && shown !== last) setLast(shown);
	useEffect(() => {
		if (shown !== undefined) return;
		const timer = setTimeout(() => setLast(undefined), LEAVING_MS);
		return () => clearTimeout(timer);
	}, [shown]);
	return shown ?? last;
}

type PageOnTopProps = { readonly leaving: boolean; readonly onClose: () => void; readonly children: ReactNode };

/** A page over the sheet's own: it takes the focus, and Escape closes it. */
function PageOnTop({ leaving, onClose, children }: PageOnTopProps) {
	const page = useRef<HTMLDivElement>(null);
	useEffect(() => page.current?.focus({ preventScroll: true }), []);
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: Escape is a shortcut; the head's trail is the control.
		<div
			className={`${styles.layer} ${styles.onTop}`}
			data-leaving={leaving}
			inert={leaving}
			onKeyDown={(event) => {
				if (event.key === "Escape" && !event.defaultPrevented) onClose();
			}}
			ref={page}
			tabIndex={-1}
		>
			{children}
		</div>
	);
}

/** The machines a chat's agent works on now: those the name of a working chat says. */
function workedOn(chats: readonly ChatRow[], machines: Fleet["machines"]): ReadonlySet<string> {
	const names = chats.filter(({ row }) => markOf(row) === "working").map(({ name }) => name.split(/[^\w-]+/));
	return new Set(machines.map(({ name }) => name).filter((name) => names.some((words) => words.includes(name))));
}

type RailProps = {
	readonly screen: Screen;
	readonly need: number;
	/** How many servers a deploy would change. */
	readonly behind: number;
	readonly inert: boolean;
	readonly onGo: (to: Screen) => void;
	readonly onChat: () => void;
};

/** The app's views as icons, the alerts with how many need you. */
function Rail({ screen, need, behind: late, inert, onGo, onChat }: RailProps) {
	const { t } = useMessages(messages);
	const current = screen.kind === "machine" ? "machines" : screen.kind;
	return (
		<nav aria-label={t("app")} className={styles.rail} inert={inert}>
			<button
				aria-current={current === "machines" ? "page" : undefined}
				aria-label={t("machines")}
				onClick={() => onGo(MAP)}
				title={t("machines")}
				type="button"
			>
				<MachinesIcon />
			</button>
			<button
				aria-current={current === "alerts" ? "page" : undefined}
				aria-label={t("alertsNeed", need)}
				onClick={() => onGo({ kind: "alerts" })}
				title={t("alerts")}
				type="button"
			>
				<InboxIcon />
				{need === 0 ? null : <span className={styles.badge}>{need > 9 ? "9+" : need}</span>}
			</button>
			<button
				aria-current={current === "updates" ? "page" : undefined}
				aria-label={t("updatesReady", late)}
				onClick={() => onGo({ kind: "updates" })}
				title={t("updates")}
				type="button"
			>
				<PublishedWithChangesIcon />
				{late === 0 ? null : <span className={`${styles.badge} ${styles.calm}`}>{late}</span>}
			</button>
			<button aria-label={t("agent")} className={styles.phoneOnly} onClick={onChat} title={t("agent")} type="button">
				<ChatBubbleIcon />
			</button>
		</nav>
	);
}

type HeadProps = Pick<HomelabProps, "held" | "route"> & {
	readonly base: Base;
	readonly onAsk: (name: string) => void;
};

/** The sheet's head: where the reader is, and the view's own controls. */
function Head({ base, held, route, onAsk }: HeadProps) {
	const { t } = useMessages(messages);
	const refreshing = held.can.refreshing;
	const refresh = useAction(held);
	const screen = route.value;
	const narrow = useNarrowViewport();
	const [phoneView, setPhoneView] = usePageSlot(PhoneView);
	const segment = (label: string, to: Base, current: boolean) => (
		<button
			aria-pressed={narrow ? phoneView === viewOf(to) : current}
			onClick={() => (narrow ? setPhoneView(viewOf(to) ?? "list") : route.go(to))}
			type="button"
		>
			{label}
		</button>
	);
	return (
		<>
			<header className={styles.head}>
				<h1>
					{screen.kind === "machine" ? (
						<>
							<button onClick={() => route.go(base)} type="button">
								{t(base.kind)}
							</button>
							<span aria-hidden="true">/</span>
							{screen.name}
						</>
					) : (
						t(screen.kind)
					)}
				</h1>
				<div className={styles.headActions}>
					{refreshing === undefined ? null : (
						<button
							aria-label={t("refresh")}
							className={styles.quiet}
							data-busy={refresh.pending}
							disabled={refresh.pending}
							onClick={() => refresh.run((ctx) => refreshing.refresh(ctx))}
							title={t("refresh")}
							type="button"
						>
							<RefreshIcon />
						</button>
					)}
					{screen.kind === "machines" ? (
						<div className={styles.segments}>
							{segment(t("map"), MAP, screen.view === "map")}
							{segment(t("list"), LIST, screen.view === "list")}
						</div>
					) : null}
					{screen.kind === "machine" ? (
						<button className={styles.button} onClick={() => onAsk(screen.name)} type="button">
							{t("ask")}
						</button>
					) : null}
				</div>
			</header>
			{refresh.error === undefined ? null : (
				<div className={styles.headError}>
					<ErrorLine text={refresh.error} />
				</div>
			)}
		</>
	);
}

const SOURCES = {
	inventory: "sourceInventory",
	metrics: "sourceMetrics",
	alerts: "sourceAlerts",
	gatus: "sourceGatus",
	beszel: "sourceBeszel",
	updates: "sourceUpdates",
} as const;

/** A line per source whose latest read failed: what shows may be old. */
function Unreachable({ sources }: { readonly sources: Readonly<Record<keyof typeof SOURCES, Source>> }) {
	const { t } = useMessages(messages);
	const names = ["inventory", "metrics", "alerts", "gatus", "beszel", "updates"] as const;
	return names.map((name) => {
		const { error } = sources[name];
		return error === null ? null : (
			<p className={styles.unreachable} data-homelab-unreachable={name} key={name}>
				{t("unreachable", t(SOURCES[name]), error)}
			</p>
		);
	});
}
