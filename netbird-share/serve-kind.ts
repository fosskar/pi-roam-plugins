// The sharing thing's server on a given machine: the things layer admits its callers, `Sharing` does the work.
import type { FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { SharingKind } from "./contract.ts";
import type { Machine } from "./machine.ts";
import { Sharing, serveSharing } from "./sharing.ts";

export function serveKind(host: FacetHost<PiRoamPrincipal>, machine: Machine): void {
	serveSharing(host, machine);
	thingServer(host, SharingKind, {
		implement: ({ self }) => {
			const sharing = self.get(Sharing, {});
			return {
				status: () => sharing.status,
				origin: () => sharing.origin,
				until: () => sharing.until,
				via: () => sharing.via,
				setVia: (args, ctx) => sharing.setVia(args, ctx),
				stop: (args, ctx) => sharing.stop(args, ctx),
			};
		},
	});
}
