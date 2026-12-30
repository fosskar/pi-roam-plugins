// The server facet: serves the sidebar's list.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveSelections } from "@earendil-works/pi-roam/v1/server";
import { AllSessions } from "./contract.ts";

export default defineFacet((host) => {
	serveSelections(host, [AllSessions]);
});
