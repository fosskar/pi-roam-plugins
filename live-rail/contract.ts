// The sidebar's one list: every session below a place, the newest activity first. Rows carry the reader's marks.
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { railPlugin } from "./plugin.ts";

export const AllSessions = railPlugin.selection("sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	sort: [{ by: "touchedAt", dir: "desc" }],
});
