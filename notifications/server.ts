// The server facet: serves the list the page watches.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveSelections } from "@earendil-works/pi-roam/v1/server";
import { WatchedSessions } from "./contract.ts";

export default defineFacet((host) => {
	serveSelections(host, [WatchedSessions]);
});
