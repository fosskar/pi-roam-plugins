// The Coding sidebar's list (Pi's `RailView`): the pins, then every project with its sessions, in each what needs the
// reader first, then done, working and the latest others; the things there and the Archive. A project's square on top
// shows that project alone.
// Other plugins' sections stay: header ones on top, body ones after the sessions.
import { Button } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	AddIcon,
	AddThing,
	ErrorLine,
	homePath,
	NotAvailable,
	navigate,
	useAction,
	useMessages,
	useMessageText,
	useNarrowViewport,
	useSelection,
} from "@earendil-works/pi-roam/v1/web";
import {
	type CodingRailSection,
	type RailModel,
	type RailRow,
	RailRowView,
} from "@earendil-works/pi-roam/v1/web/coding";
import { type ReactNode, useContext, useMemo, useState } from "react";
import { useAsks } from "./asks.ts";
import { AllSessions } from "./contract.ts";
import { Fold } from "./fold.tsx";
import { byProject, type ProjectSessions, type SessionRow } from "./groups.ts";
import { useLastSession } from "./last-session.ts";
import styles from "./live-rail.module.css";
import { messages } from "./messages.ts";
import { Archive, ProjectRow, Things } from "./places.tsx";
import { huesOf, RowsKnowing, Session, SessionIfOpen, Square, useOpen, useRowsModel } from "./rows.tsx";

const SEARCH = "pi.coding.search";
const PINNED = "pi.coding.pinned-section";
const PLACES = "pi.coding.places";
const ARCHIVE = "pi.coding.archive-section";

/** The app's list, not a history entry's: moving between sessions opens no new one. */
const APP = { screen: CodingApp } as const;

/** How many idle sessions a project shows before the rest is asked for. */
const IDLE = 5;

const NO_ROWS: readonly RailRow[] = [];

export function LiveRail({ model }: { readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const { root, sections } = model;
	const narrow = useNarrowViewport();
	const asks = useAsks();
	const [chosen, choose] = useState<WorkspaceId>();
	const [words, setWords] = useState("");
	const all = useSelection(AllSessions, { workspace: root, ...APP });
	useLastSession(all.kind === "ready" ? all.rows[0]?.row : undefined);
	const level = model.source.useLevel(root, model.rootPath);
	const rows = all.kind === "ready" ? all.rows : undefined;
	const places = useMemo(() => (level.kind === "ready" ? model.level(level.value).places : NO_ROWS), [level, model]);
	const used = useMemo(() => new Set(rows?.map((row) => row.parent).filter((place) => place !== root)), [rows, root]);
	const hues = useMemo(
		() =>
			huesOf(
				places.map((row) => row.workspace),
				used,
			),
		[places, used],
	);
	const searching = words.trim() !== "";
	const known = useMemo(() => byProject(rows ?? [], asks, "", false), [rows, asks]);
	const know = useMemo(() => {
		const projects = new Map(
			[...known].map(([at, { live, idle, state }]) => [at, { count: live.length + idle.length, state }]),
		);
		return { asks, hues, projects, searching };
	}, [asks, hues, known, searching]);
	const rowsModel = useRowsModel(model);
	const place = chosen !== undefined && hues.has(chosen) ? chosen : undefined;
	// What is known of a project already, shown until its own list is in.
	const early = useMemo(() => rows?.filter((row) => place === undefined || row.parent === place), [rows, place]);
	const filtering = place !== undefined || searching;
	const section = (part: string) => sections.find((each) => each.part === part);
	const pinned = section(PINNED);
	const others = sections.filter(
		({ part }) => part !== SEARCH && part !== PINNED && part !== PLACES && part !== ARCHIVE,
	);
	const draw = ({ part, component: Part }: CodingRailSection, given = model) => (
		<Part key={part} model={given} root={root} />
	);
	const search = section(SEARCH);
	return (
		<RowsKnowing value={know}>
			<nav aria-label={t("rail")} className={styles.rail} data-coding-rail={root}>
				<div className={styles.top}>
					{others.filter(({ slot }) => slot === "header").map((each) => draw(each))}
					<New model={model} place={place ?? root} />
					{/* A phone has no key for Pi's search. */}
					{narrow && search !== undefined ? draw(search) : null}
					<input
						aria-label={t("filter")}
						className={styles.filter}
						onChange={(event) => setWords(event.target.value)}
						placeholder={t("filter")}
						type="search"
						value={words}
					/>
					<fieldset aria-label={t("projects")} className={styles.chips}>
						{hues.size === 0 ? null : (
							<button aria-pressed={place === undefined} onClick={() => choose(undefined)} type="button">
								{t("all")}
							</button>
						)}
						{[...hues.keys()].map((each) => (
							<Chip
								asks={["needs", "failed"].includes(know.projects.get(each)?.state ?? "idle")}
								key={each}
								model={model}
								onChoose={() => choose(each === place ? undefined : each)}
								place={each}
								pressed={each === place}
							/>
						))}
						<Other model={model} />
					</fieldset>
				</div>
				<Sessions
					early={early}
					filtering={filtering}
					model={rowsModel}
					// Pi's own section lists every pin and lets the rows' menus offer Pin: it stays, out of sight while filtering.
					pins={
						pinned === undefined ? undefined : (
							<div className={styles.pins} hidden={filtering}>
								{draw(pinned, rowsModel)}
							</div>
						)
					}
					places={places}
					project={place}
					root={root}
					words={words}
				/>
				{others.map((each) =>
					each.slot === "header" ? null : (
						<section key={each.part}>
							{each.title === undefined ? null : <h3 className={styles.title}>{text(each.title)}</h3>}
							{draw(each)}
						</section>
					),
				)}
				<Archive place={place ?? root} />
			</nav>
		</RowsKnowing>
	);
}

const start = (at: WorkspaceId) => navigate(homePath(["~new", at], CodingApp));

/** New session where the list is. */
function New({ model, place }: { readonly model: RailModel; readonly place: WorkspaceId }) {
	const { t } = useMessages(messages);
	const there = model.source.useFacts(place);
	if (there.kind !== "ready" || !there.value.makes.includes(SessionWorkspace.name)) return null;
	return (
		<Button className={styles.start} data-coding-new="" hierarchy="tertiary" onClick={() => start(place)}>
			{t("newSession")}
		</Button>
	);
}

/** Whatever else can be made at the root (a project first of all), at the end of the projects. */
function Other({ model }: { readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const root = model.source.useFacts(model.root);
	const [adding, setAdding] = useState(false);
	if (root.kind !== "ready" || !model.offersAny(root.value)) return null;
	return (
		<>
			<button
				aria-label={t("newOther")}
				className={styles.other}
				onClick={() => setAdding(true)}
				title={t("newOther")}
				type="button"
			>
				<AddIcon />
			</button>
			{adding ? (
				<AddThing
					instead={new Map([[SessionWorkspace.name, start]])}
					onAdded={() => setAdding(false)}
					onClose={() => setAdding(false)}
					opens
					workspace={model.root}
				/>
			) : null}
		</>
	);
}

/** A project as a filter: its colour, a dot while a session of its needs the reader. */
function Chip({
	asks,
	place,
	pressed,
	onChoose,
	model,
}: {
	readonly asks: boolean;
	readonly place: WorkspaceId;
	readonly pressed: boolean;
	readonly onChoose: () => void;
	readonly model: RailModel;
}) {
	const { t } = useMessages(messages);
	const name = model.source.useName(place);
	if (name.kind !== "ready") return null;
	return (
		<button
			aria-label={asks ? `${name.value}, ${t("needs")}` : name.value}
			aria-pressed={pressed}
			data-asks={asks ? "" : undefined}
			onClick={onChoose}
			title={name.value}
			type="button"
		>
			<Square place={place} />
		</button>
	);
}

/** The sessions by project, a page at a time: of `project` alone where one is chosen. */
function Sessions({
	early,
	root,
	project,
	places,
	words,
	filtering,
	pins,
	model,
}: {
	readonly early: readonly SessionRow[] | undefined;
	readonly root: WorkspaceId;
	readonly project: WorkspaceId | undefined;
	/** The projects right below the root, by name. */
	readonly places: readonly RailRow[];
	readonly words: string;
	readonly filtering: boolean;
	readonly pins: ReactNode;
	readonly model: RailModel;
}) {
	const { t } = useMessages(messages);
	const list = useSelection(AllSessions, { workspace: project ?? root, ...APP });
	const { asks, searching } = useContext(RowsKnowing);
	const more = useAction();
	const rows = list.kind === "ready" ? list.rows : list.kind === "loading" ? early : undefined;
	const pinsApart = pins !== undefined && !filtering;
	const projects = useMemo(() => byProject(rows ?? [], asks, words, pinsApart), [rows, asks, words, pinsApart]);
	// A project without sessions shows too, so it can be opened; not while words are searched for.
	const top = places.filter(
		({ workspace }) => projects.has(workspace) || (!searching && (project === undefined || project === workspace)),
	);
	const nested = [...projects.keys()].filter((at) => at !== root && !places.some((row) => row.workspace === at));
	const loose = projects.get(root);
	return (
		<>
			{pins}
			{top.map((row) => (
				<Project key={row.workspace} model={model} place={row.workspace} sessions={projects.get(row.workspace)}>
					<RailRowView model={model} row={row} />
				</Project>
			))}
			{nested.map((at) => (
				<Project key={at} model={model} place={at} sessions={projects.get(at)}>
					<ProjectRow model={model} place={at} />
				</Project>
			))}
			{loose === undefined ? null : (
				<Fold count={loose.live.length + loose.idle.length} name="loose" title={t("noProject")}>
					<ProjectList model={model} sessions={loose} />
				</Fold>
			)}
			<Things model={model} place={project ?? root} words={words} />
			{list.kind === "unavailable" ? <NotAvailable /> : null}
			{list.kind === "failed" ? <ErrorLine text={list.error} /> : null}
			{list.kind === "ready" && projects.size === 0 && (searching || top.length === 0) ? (
				<p className={styles.note}>{t(searching ? "noMatch" : "empty")}</p>
			) : null}
			{list.kind === "ready" && list.moreAfter ? (
				<Button hierarchy="tertiary" onClick={() => more.run((ctx) => list.more(ctx))} pending={more.pending}>
					{t("more")}
				</Button>
			) : null}
			<ErrorLine text={more.error} />
		</>
	);
}

/** A project: its row (`children`), whose square folds it, and its sessions. */
function Project({
	place,
	sessions,
	model,
	children,
}: {
	readonly place: WorkspaceId;
	readonly sessions: ProjectSessions | undefined;
	readonly model: RailModel;
	readonly children: ReactNode;
}) {
	const open = useOpen(place);
	return (
		<section className={styles.project} data-live-project={place}>
			{children}
			{open && sessions !== undefined ? <ProjectList model={model} sessions={sessions} /> : null}
		</section>
	);
}

/** A project's sessions: every live one, the latest idle ones and the rest on request. */
function ProjectList({ sessions, model }: { readonly sessions: ProjectSessions; readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const { searching } = useContext(RowsKnowing);
	const [whole, setWhole] = useState(false);
	const { live, idle } = sessions;
	// One more is shown, not offered.
	const shown = whole || searching || idle.length <= IDLE + 1 ? idle.length : IDLE;
	return (
		<>
			<ul className={styles.sessions}>
				{[...live, ...idle.slice(0, shown)].map((row) => (
					<Session key={row.row} model={model} row={row} />
				))}
				{idle.slice(shown).map((row) => (
					<SessionIfOpen key={row.row} model={model} row={row} />
				))}
			</ul>
			{idle.length > IDLE + 1 && !searching ? (
				<button className={styles.rest} onClick={() => setWhole(!whole)} type="button">
					{whole ? t("less") : t("rest", idle.length - shown)}
				</button>
			) : null}
		</>
	);
}
