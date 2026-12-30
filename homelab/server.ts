// The server facet: the monitor, the fleet thing and the chats' desk giving each caller what it reads (the things layer
// admits; nothing here checks a caller), and the room the chats are made in.
import {
	type Ctx,
	callerKeyOf,
	defineFacet,
	type FacetHost,
	type FolderPath,
	forbidden,
	type PiRoamPrincipal,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeThing, makeWorkspace, serveRequestTypes, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { NIXFILES } from "./config.server.ts";
import { ChangeRequest, DeskKind, FleetKind, Room } from "./contract.ts";
import { Monitor, serveMonitor } from "./monitor.ts";
import { homelabPlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
	serveMonitor(host);
	serveFleet(host);
	serveRequestTypes(self, [ChangeRequest]);
});

const NO_ROOM: Room = { workspace: "" as WorkspaceId, desk: "" as ThingId };

const RoomValue = homelabPlugin.thingValue(FleetKind, "room", { version: 1, schema: Room, empty: NO_ROOM });

/** Serves the fleet kind and the desk kind on `host`; the room's project works in `folder`. */
export function serveFleet(host: FacetHost<PiRoamPrincipal>, folder: string = NIXFILES): void {
	thingServer(host, FleetKind, {
		values: [RoomValue],
		implement: ({ thing, self }) => {
			const monitor = self.get(Monitor, {});
			const room = RoomValue.at(self, thing);
			// One make at a time: two pages opening the app at once get one room.
			let opening: Promise<void> | undefined;
			const open = async (ctx: Ctx<PiRoamPrincipal>) => {
				const current = room.value.value;
				const workspaceStands = await stands(current.workspace, current.workspace, ctx);
				if (workspaceStands && (await stands(current.workspace, current.desk, ctx))) return;
				const { principal } = ctx;
				if (principal?.kind !== "person") throw forbidden("homelab: only a person opens the room");
				const by: Person = { kind: "person", person: principal.person };
				const made = workspaceStands
					? { workspace: current.workspace, desk: await makeDesk(by, current.workspace, ctx), folder }
					: await makeRoom(by, folder, ctx);
				await room.update(() => made, ctx);
			};
			return {
				fleet: () => monitor.fleet,
				alerts: () => monitor.alerts,
				beszel: () => monitor.beszel,
				updates: () => monitor.updates,
				refresh: (ctx) => monitor.refresh(ctx),
				room: () => room.value,
				openRoom: async (_args, ctx) => {
					opening ??= open(ctx).finally(() => {
						opening = undefined;
					});
					await opening;
					return {};
				},
			};
		},
	});
	thingServer(host, DeskKind, {
		implement: ({ self }) => {
			const monitor = self.get(Monitor, {});
			return {
				fleet: () => monitor.fleet,
				alerts: () => monitor.alerts,
				beszel: () => monitor.beszel,
				updates: () => monitor.updates,
			};
		},
	});
}

type Person = { readonly kind: "person"; readonly person: Extract<PiRoamPrincipal, { kind: "person" }>["person"] };

/** Whether `thing` still stands in `workspace`: neither deleted nor archived. */
async function stands(
	workspace: WorkspaceId,
	thing: ThingId | WorkspaceId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<boolean> {
	if (workspace === "" || thing === "") return false;
	const things = await ctx.get(Things, {});
	return (await things.answerOf({ workspace, thing, callerKey: callerKeyOf({ kind: "server" }) }, ctx)) !== null;
}

/** Makes the desk in `workspace` for `by`. */
async function makeDesk(by: Person, workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<ThingId> {
	const things = await ctx.get(Things, {});
	const { thing: desk } = await makeThing(things, DeskKind, { workspace, name: "Homelab desk", input: {}, by }, ctx);
	return desk;
}

/** Makes the room for `by`: a private project in nixfiles (the fleet is for Pi's Admins alone), and its desk. */
async function makeRoom(by: Person, folder: string, ctx: Ctx<PiRoamPrincipal>): Promise<Room> {
	const things = await ctx.get(Things, {});
	const { workspace } = await makeWorkspace(
		things,
		Project,
		{
			workspace: await things.pi({}, ctx),
			name: "Homelab",
			input: { folder: folder as FolderPath, private: true },
			by,
		},
		ctx,
	);
	const desk = await makeDesk(by, workspace, ctx);
	return { workspace, desk, folder };
}
