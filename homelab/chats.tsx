// The chats: sessions in the room, one per investigation. Making one, the message that starts it, and the room itself,
// which the app opens the first time it shows.
import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { type EpochMs, idOf, PI_WORKSPACE, type SessionId, sessionOf, uuidv7 } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { mentionPart } from "@earendil-works/pi-roam/v1/mentions";
import { AgentConversation, type SendPart, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ErrorLine,
	type Held,
	useAction,
	useHeld,
	useMessages,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { firstOffered, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { type RowStatus, useMainConversation, useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { type FleetKind, MachineMention, type Room } from "./contract.ts";
import { messages } from "./messages.ts";

const NO_READ = [] as const;
const CHILDREN = ["children"] as const;

export const ORCHESTRATOR_NAME = "Orchestrator";

/** One chat, as the history lists it. */
export type ChatRow = {
	readonly session: SessionId;
	readonly name: string;
	readonly row: RowStatus;
	readonly at: EpochMs;
};

/** What starts a chat without typing: its name, and its first message. */
export type Opening = { readonly name: string; readonly parts: readonly SendPart[] };

export type Chats = {
	/** Every chat, the newest first. */
	readonly rows: readonly ChatRow[];
	/** The existing chat to open or reuse by default: "Orchestrator" if present, else the newest. */
	readonly preferred: SessionId | undefined;
	/** Makes a chat (named by its first message where `name` is left out); `undefined` while it isn't known how. */
	readonly make: ((name: string | undefined, context: Parameters<Made>[0]) => Promise<SessionId>) | undefined;
	/** Sends a ready message into the current or preferred chat, or makes one when none exists; `undefined` while busy. */
	readonly start: ((opening: Opening) => void) | undefined;
	readonly models: ReturnType<typeof useSessionModels>;
	readonly model: ModelChoice | null;
	readonly setModel: (model: ModelChoice) => void;
	/** What a start says: a refusal, or its message on its way. */
	readonly status: ReactNode;
};

type Made = Parameters<ReturnType<typeof useAction>["run"]>[0];

/** The parts of a message naming `machine` where the room's desk is known. */
export function naming(room: Room, machine: string): SendPart {
	return room.desk === ""
		? machine
		: mentionPart(MachineMention, { workspace: room.workspace, desk: room.desk, machine }, machine);
}

/** Opens the room once per page where there is none, or it is gone; answers why it couldn't. */
export function useRoom(held: Held<typeof FleetKind.contract, readonly ["room"]>): string | undefined {
	const { room } = held.data;
	const place = useWorkspace(room.workspace === "" ? undefined : room.workspace, NO_READ);
	const gone = room.workspace === "" || place.kind === "unavailable";
	const chat = held.can.chat;
	const { run, error } = useAction(held);
	const asked = useRef(false);
	useEffect(() => {
		if (!gone) {
			asked.current = false;
			return;
		}
		if (chat === undefined || asked.current) return;
		asked.current = true;
		void run((ctx) => chat.openRoom({}, ctx)).then((result) => {
			if (result.kind !== "done") asked.current = false;
		});
	}, [gone, chat, run]);
	return error;
}

/** The chats in `room`; `onSession` hears each one as `start` opens or makes it. */
export function useChats(room: Room, _current: SessionId | null, onSession: (session: SessionId) => void): Chats {
	const { t } = useMessages(messages);
	const place = useWorkspace(room.workspace === "" ? undefined : room.workspace, CHILDREN);
	// Pi's own default, as it is now: the room's project keeps the one from when it was made.
	const defaults = useNearestDefaults(PI_WORKSPACE);
	const models = useSessionModels(room.workspace === "" ? undefined : room.workspace, "new");
	const [picked, setModel] = useState<ModelChoice>();
	const preset = defaults.kind === "ready" ? defaults.defaults?.model : undefined;
	const model = picked ?? preset ?? firstOffered(models.kind === "ready" ? models.rows : undefined) ?? null;
	const devices = useThings(PI_WORKSPACE, { kind: ThisDevice });
	const device = devices.kind === "ready" ? devices.rows.map((row) => idOf(ThisDevice, row)).find(Boolean) : undefined;
	const action = useAction();
	const [started, setStarted] = useState<Started>();
	const children = place.kind === "ready" ? place.held.data.children.rows : undefined;
	const rows = useMemo(
		() =>
			(children ?? [])
				.flatMap((child): ChatRow[] =>
					child.kind === SessionWorkspace.name && child.presence.kind === "present"
						? [
								{
									session: sessionOf(child.workspace),
									name: child.name,
									row: child.presence,
									at: child.presence.touchedAt,
								},
							]
						: [],
				)
				.toSorted((a, b) => b.at - a.at),
		[children],
	);
	const preferred = useMemo(() => rows.find((row) => row.name === ORCHESTRATOR_NAME)?.session, [rows]);
	// Actions (Deploy, Investigate, Ask) always go to the Orchestrator session, never an unrelated older chat.
	const target = preferred;
	const maker = place.kind === "ready" ? place.held.can.make : undefined;
	const known =
		maker !== undefined &&
		defaults.kind !== "loading" &&
		devices.kind !== "loading" &&
		(model !== null || models.kind !== "loading");
	const make: Chats["make"] = known
		? async (name, context) => {
				if (model === null) throw new Error(t("noModel"));
				if (device === undefined) throw new Error(t("noDevice"));
				const { workspace } = await maker.makeWorkspace(
					{
						kind: SessionWorkspace.name,
						name: name?.slice(0, 200) ?? t("newChat"),
						// Said, not left to the project's default: where that can't be used, Pi starts in an empty folder instead.
						input: {
							model,
							location: {
								kind: "folder",
								location: { machine: device, folder: room.folder ?? "~/Projects/nixfiles" },
							},
							...(name === undefined ? { nameFromFirstMessage: true } : {}),
						},
					},
					context,
				);
				return sessionOf(workspace);
			}
		: undefined;
	const begin = async (opening: Opening) => {
		if (target !== undefined) {
			setStarted({ session: target, parts: opening.parts, requestId: uuidv7() });
			onSession(target);
			return;
		}
		await action.run(async (ctx) => {
			if (make === undefined) return;
			const session = await make(ORCHESTRATOR_NAME, ctx);
			setStarted({ session, parts: opening.parts, requestId: uuidv7() });
			onSession(session);
		});
	};
	return {
		rows,
		preferred,
		make,
		start:
			(target !== undefined || make !== undefined) && !action.pending && started === undefined
				? (opening) => void begin(opening)
				: undefined,
		models,
		model,
		setModel,
		status: (
			<>
				<ErrorLine text={action.error} />
				{started === undefined ? null : (
					<FirstMessage key={started.requestId} onDone={() => setStarted(undefined)} started={started} />
				)}
			</>
		),
	};
}

/** A chat made whose first message is still to be sent. */
type Started = { readonly session: SessionId; readonly parts: readonly SendPart[]; readonly requestId: string };

/** Sends a new chat's first message once its conversation is there. */
function FirstMessage({ started, onDone }: { readonly started: Started; readonly onDone: () => void }) {
	const { t } = useMessages(messages);
	const { session, parts, requestId } = started;
	const main = useMainConversation(session);
	const conversation = main.kind === "ready" ? main.main : undefined;
	const feed = useHeld(AgentConversation, conversation == null ? undefined : { session, conversation }, NO_READ);
	const sender = feed.kind === "ready" ? feed.held.can.send : undefined;
	const { run, error } = useAction(feed.kind === "ready" ? feed.held : undefined);
	const [tries, setTries] = useState(0);
	const sent = useRef(-1);
	const done = useRef(onDone);
	done.current = onDone;
	useEffect(() => {
		if (sender === undefined || sent.current === tries) return;
		sent.current = tries;
		// The same id at each try: taken once, whichever arrives.
		void run((ctx) => sender.submit({ parts: [...parts], whenBusy: "steer", requestId }, ctx)).then((result) => {
			if (result.kind === "done") done.current();
		});
	}, [sender, run, parts, requestId, tries]);
	const failed =
		error !== undefined ||
		main.kind === "failed" ||
		main.kind === "unavailable" ||
		feed.kind === "failed" ||
		feed.kind === "unavailable" ||
		(feed.kind === "ready" && sender === undefined);
	if (!failed) return null;
	return (
		<Stack align="center" direction="row" gap="small" wrap="wrap">
			<Text>{t("notSent")}</Text>
			<Button density="compact" hierarchy="secondary" onClick={() => setTries((before) => before + 1)}>
				{t("tryAgain")}
			</Button>
			<Button density="compact" hierarchy="secondary" onClick={onDone}>
				{t("closeChat")}
			</Button>
			<ErrorLine text={error} />
		</Stack>
	);
}
