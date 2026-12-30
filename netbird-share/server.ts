// The server facet: the sharing thing, at this machine's public address.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thisMachine } from "./machine.ts";
import { serveKind } from "./serve-kind.ts";

export default defineFacet((host) => serveKind(host, thisMachine));
