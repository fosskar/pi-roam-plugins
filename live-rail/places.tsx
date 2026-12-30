// What the sidebar shows of a place beside its sessions: the project chosen as a row of Pi's own (its page, its whole
// menu), the things there as the foot's switch says, and what is archived below.
import { Button, IconButton } from "@earendil-works/elanor-react";
import type { ArchivedRow, Context, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
	ConfirmPopover,
	DeleteIcon,
	ErrorLine,
	useAction,
	useArchived,
	useLinks,
	useLocate,
	useMessages,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { type RailModel, type RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { useMemo } from "react";
import { Fold } from "./fold.tsx";
import styles from "./live-rail.module.css";
import { messages } from "./messages.ts";
import { Square } from "./rows.tsx";

/** Only what the reader may do at a place is read of it. */
const NO_READ = [] as const;

/** Pi down to `place`, the root's own path at once. */
function usePath(model: RailModel, place: WorkspaceId): readonly WorkspaceId[] | undefined {
	const located = useLocate(place === model.root ? undefined : { kind: "workspace", workspace: place });
	const found = located.kind === "ready" ? located.path : undefined;
	return useMemo(
		() => (place === model.root ? model.rootPath : found?.map((row) => row.workspace)),
		[model.root, model.rootPath, place, found],
	);
}

/** A project below another place, whose row that place's level has: found by its path. */
export function ProjectRow({ place, model }: { readonly place: WorkspaceId; readonly model: RailModel }) {
	const path = usePath(model, place);
	const above = useMemo(() => path?.slice(0, -1) ?? [], [path]);
	const level = model.source.useLevel(above.at(-1), above);
	const row =
		level.kind === "ready" ? model.level(level.value).places.find((each) => each.workspace === place) : undefined;
	return (
		<div className={styles.project} data-live-project={place}>
			{row === undefined ? null : <RailRowView model={model} row={row} />}
		</div>
	);
}

/** The things of `place`: those with a view of their own, or all, as the foot's switch says; none, nothing. */
export function Things({
	place,
	model,
	words,
}: {
	readonly place: WorkspaceId;
	readonly model: RailModel;
	readonly words: string;
}) {
	const path = usePath(model, place);
	return model.thingsShown === "none" || path === undefined ? null : (
		<ThingsAt model={model} path={path} place={place} words={words} />
	);
}

function ThingsAt({
	place,
	path,
	model,
	words,
}: {
	readonly place: WorkspaceId;
	readonly path: readonly WorkspaceId[];
	readonly model: RailModel;
	readonly words: string;
}) {
	const { t } = useMessages(messages);
	const things = model.things(place, path, model.source.useThings(place), model.source.useGrouping());
	if (things.kind === "loading") return null;
	if (things.kind === "failed") return <ErrorLine text={things.error} />;
	const word = words.trim().toLocaleLowerCase();
	const draw = (name: string, title: string, rows: readonly RailRow[], folded = false) => {
		const shown = rows.filter((row) => row.name.toLocaleLowerCase().includes(word));
		return shown.length === 0 ? null : (
			<Fold count={shown.length} folded={folded} name={name} title={title}>
				<ul>
					{shown.map((row) => (
						<li key={row.kind === "thing" ? row.thing : row.workspace}>
							<RailRowView model={model} row={row} />
						</li>
					))}
				</ul>
			</Fold>
		);
	};
	const all = model.thingsShown === "all";
	const here = all ? things.here.flatMap((group) => group.rows) : [];
	return (
		<>
			{draw("things", t("things"), [...things.content, ...here])}
			{all
				? draw(
						"inherited",
						t("inherited"),
						things.above.flatMap((group) => group.rows),
						true,
					)
				: null}
			{all ? draw("disabled", t("disabled"), things.hidden, true) : null}
		</>
	);
}

/** What is archived below `place`, read only while open. */
export function Archive({ place }: { readonly place: WorkspaceId }) {
	const { t } = useMessages(messages);
	return (
		<Fold folded name="archive" title={t("archive")}>
			<Archived place={place} />
		</Fold>
	);
}

function Archived({ place }: { readonly place: WorkspaceId }) {
	const { t } = useMessages(messages);
	const list = useArchived(place, { screen: CodingApp });
	const more = useAction();
	if (list.kind === "loading") return null;
	if (list.kind === "failed") return <ErrorLine text={list.error} />;
	if (list.kind === "unavailable" || list.rows.length === 0)
		return <p className={styles.note}>{t("nothingArchived")}</p>;
	return (
		<>
			<ul>
				{list.rows.map((row) => (
					<ArchivedItem key={row.workspace} row={row} />
				))}
			</ul>
			{list.moreAfter ? (
				<Button hierarchy="tertiary" onClick={() => more.run((ctx) => list.more(ctx))} pending={more.pending}>
					{t("more")}
				</Button>
			) : null}
			<ErrorLine text={more.error} />
		</>
	);
}

/** An archived session or project: a press restores and opens it; Delete asks first. */
function ArchivedItem({ row }: { readonly row: ArchivedRow }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const parent = useWorkspace(row.parent, NO_READ);
	const held = parent.kind === "ready" ? parent.held : undefined;
	const move = held?.can.move;
	const action = useAction(held);
	const restore = async (ctx: Context) => {
		await move?.archiveWorkspace({ workspace: row.workspace, archived: false }, ctx);
		links.open({ kind: "workspace", workspace: row.workspace });
	};
	return (
		<li>
			<div className={styles.archived} data-live-archived={row.workspace}>
				<Square place={row.parent} />
				<button
					disabled={move === undefined}
					onClick={() => action.run(restore)}
					title={t("restore", row.name)}
					type="button"
				>
					{row.name}
				</button>
				<TimeAgo at={row.archivedAt} />
				{move === undefined ? null : (
					<ConfirmPopover
						act={t("delete")}
						onConfirm={async (ctx) => {
							await move.removeWorkspace({ workspace: row.workspace }, ctx);
						}}
						text={t("deleteText")}
						title={t("deleteTitle", row.name)}
						trigger={
							<IconButton aria-label={t("deleteTitle", row.name)} density="compact" hierarchy="tertiary">
								<DeleteIcon />
							</IconButton>
						}
					/>
				)}
			</div>
			<ErrorLine text={action.error} />
		</li>
	);
}
