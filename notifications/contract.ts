// The sessions the page watches: every one below Pi, the newest activity first. Rows carry the reader's marks.
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { notificationsPlugin } from "./plugin.ts";

export const WatchedSessions = notificationsPlugin.selection("sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	sort: [{ by: "touchedAt", dir: "desc" }],
});
