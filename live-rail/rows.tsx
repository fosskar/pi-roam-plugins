// The rows: Pi's own (their link, menu, drag and marks). A project's has its colour as its fold; a session's says its
// state in a word beside its mark, or its age. The row's look is wrapped, the row itself is never copied.
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { slotOf, useHost, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { type RailModel, type RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { type ComponentType, createContext, memo, useContext, useMemo } from "react";
import { Folds } from "./fold.tsx";
import { type SessionRow, type State, stateOf } from "./groups.ts";
import styles from "./live-rail.module.css";
import { messages } from "./messages.ts";

/** How many colours `live-rail.module.css` has (`data-hue`). */
const HUES = 6;

/** What the rows read beside themselves: the sessions waiting for the reader, and each project's colour. */
export type RowsKnow = {
	readonly asks: ReadonlySet<WorkspaceId>;
	readonly hues: ReadonlyMap<WorkspaceId, number>;
	/** How many sessions each project shows, and the most urgent state among them. */
	readonly projects: ReadonlyMap<WorkspaceId, { readonly count: number; readonly state: State }>;
	/** While the reader filters by words, every project is open. */
	readonly searching: boolean;
};
export const RowsKnowing = createContext<RowsKnow>({
	asks: new Set(),
	hues: new Map(),
	projects: new Map(),
	searching: false,
});

/** A colour per project: the ones right below the root first, by when they were made, so a new one changes no other. */
export function huesOf(
	places: readonly WorkspaceId[],
	others: Iterable<WorkspaceId>,
): ReadonlyMap<WorkspaceId, number> {
	const hues = new Map<WorkspaceId, number>();
	for (const place of [...[...places].sort(), ...[...others].sort()])
		if (!hues.has(place)) hues.set(place, hues.size % HUES);
	return hues;
}

/** A project's colour; an outline for a session in none. */
export function Square({ place }: { readonly place: WorkspaceId | undefined }) {
	const { hues } = useContext(RowsKnowing);
	return <span aria-hidden className={styles.square} data-hue={place === undefined ? undefined : hues.get(place)} />;
}

function RowSquare({ row }: { readonly row: RailRow }) {
	return <Square place={isSession(row) ? row.path.at(-2) : row.workspace} />;
}

const isSession = (row: RailRow) => row.kind === "workspace" && row.workspaceKind === SessionWorkspace.name;

type Mark = ComponentType<{ readonly row: RailRow }>;

/** `Own`, Pi's mark of a session, after its state in a word; a session waiting for the reader has a mark of its own. */
function markWithState(Own: Mark): Mark {
	return function MarkWithState({ row }) {
		const { t } = useMessages(messages);
		const { asks } = useContext(RowsKnowing);
		if (row.kind !== "workspace" || row.presence.kind !== "present") return null;
		const state = stateOf(row.presence, row.workspace, asks);
		if (state === "idle") return null;
		return (
			<span className={styles.mark} data-state={state}>
				{t(state)}
				{state === "needs" ? (
					<span aria-hidden className={styles.asks}>
						?
					</span>
				) : (
					<Own row={row} />
				)}
			</span>
		);
	};
}

/** A folded project's end: what is most urgent in it, else how many sessions it holds. */
function ProjectEnd({ row }: { readonly row: RailRow }) {
	const { t } = useMessages(messages);
	const project = useContext(RowsKnowing).projects.get(row.workspace);
	const open = useOpen(row.workspace);
	if (open || project === undefined) return null;
	return (
		<span className={styles.mark} data-state={project.state}>
			{project.state === "idle" ? project.count : t(project.state)}
		</span>
	);
}

const foldOf = (place: WorkspaceId) => `project:${place}`;

/** Whether project `place` shows its sessions: until the reader folds it. */
export function useOpen(place: WorkspaceId): boolean {
	const [kept] = usePageSlot(Folds, foldOf(place));
	const { searching } = useContext(RowsKnowing);
	return searching || kept !== false;
}

/** One wrapped mark per mark of Pi's, so a row drawn again keeps its own. */
const marks = new WeakMap<Mark, Mark>();
function withState(own: Mark): Mark {
	const made = marks.get(own) ?? markWithState(own);
	marks.set(own, made);
	return made;
}

/** A project's fold as Pi's rows read it. */
function useProjectOpening(place: WorkspaceId): "person" | "folded" {
	return useOpen(place) ? "person" : "folded";
}

/** Pi's model with the look above, and projects open until folded. */
export function useRowsModel(model: RailModel): RailModel {
	const host = useHost();
	return useMemo(
		() => ({
			...model,
			state: { ...model.state, useOpening: useProjectOpening },
			toggle: (place, open) => slotOf(host, Folds, foldOf(place)).set(open),
			look: (row) => {
				const look = model.look(row);
				// A thing keeps its kind's icon.
				if (row.kind === "thing") return look;
				const icon = { kind: "row", component: RowSquare } as const;
				if (!isSession(row)) return { ...look, icon, line: ProjectEnd };
				return { ...look, lead: "icon", icon, mark: look.mark === undefined ? undefined : withState(look.mark) };
			},
		}),
		[model, host],
	);
}

/** A list's row as Pi's rows take it. */
function railRowOf(row: SessionRow): RailRow {
	const { touchedAt, attention, summary, marks } = row;
	return {
		kind: "workspace",
		workspace: row.row,
		workspaceKind: row.kind,
		name: row.name,
		path: [row.parent, row.row],
		presence: { kind: "present", touchedAt, attention, summary, marks },
		access: undefined,
	};
}

type SessionProps = { readonly row: SessionRow; readonly model: RailModel };

/** One session of the list, its row made again only when the list's own changes. */
export const Session = memo(function Session({ row, model }: SessionProps) {
	const railRow = useMemo(() => railRowOf(row), [row]);
	const { asks } = useContext(RowsKnowing);
	return (
		<li data-live-state={stateOf(row, row.row, asks)}>
			<RailRowView model={model} row={railRow} />
		</li>
	);
});

/** `row` only while it is what the main area shows: a session the list keeps back is never the one missing. */
export function SessionIfOpen({ row, model }: SessionProps) {
	const railRow = useMemo(() => railRowOf(row), [row]);
	return model.state.useSelected(railRow) ? <Session model={model} row={row} /> : null;
}
