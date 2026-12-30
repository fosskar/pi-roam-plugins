// The plugin's texts people read.
import { formatTime } from "@earendil-works/pi-roam/v1";
import { netbirdSharePlugin } from "./plugin.ts";

const END = { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" } as const;

export const messages = netbirdSharePlugin.messages({
	en: {
		kindTitle: "Share via NetBird",
		tickRead: "Read",
		tickEdit: "Edit",
		help: "Invite people from anywhere through your own NetBird proxy. Only someone with an invite link gets in.",
		on: (until: number) => `Sharing is on until ${formatTime(until, END)}`,
		off: "Turns on with the first public link, for as long as you choose there.",
		unavailable: "This machine has no public address. Deploy the pi-roam feature from nixfiles.",
		via: "Via NetBird",
		viaOff: "Makes a public link that works from anywhere.",
		viaOn: "The link will be public. Anyone who has it can join.",
		viaStarting: "Turning sharing on…",
		days: "Sharing stays on for",
		daysHint: "Public links stop working after that, whatever their own validity.",
		dayCount: (days: number) => (days === 1 ? "1 day" : `${days} days`),
		waiting: "On, but NetBird isn't connected on this machine. It comes back by itself.",
		stop: "Stop public sharing",
		netbirdDown: "NetBird isn't connected on this machine.",
	},
	de: {
		kindTitle: "Über NetBird teilen",
		tickRead: "Lesen",
		tickEdit: "Bearbeiten",
		help: "Lade Leute von überall über deinen eigenen NetBird-Proxy ein. Nur wer einen Einladungslink hat, kommt hinein.",
		on: (until: number) => `Teilen ist an bis ${formatTime(until, END)}`,
		off: "Geht mit dem ersten öffentlichen Link an, für so lange, wie du dort wählst.",
		unavailable: "Diese Maschine hat keine öffentliche Adresse. Deploye das pi-roam-Feature aus nixfiles.",
		via: "Über NetBird",
		viaOff: "Erstellt einen öffentlichen Link, der überall funktioniert.",
		viaOn: "Der Link wird öffentlich. Wer ihn hat, kann beitreten.",
		viaStarting: "Teilen wird eingeschaltet…",
		days: "Teilen bleibt an für",
		daysHint: "Danach funktionieren öffentliche Links nicht mehr, egal wie lange sie selbst gelten.",
		dayCount: (days: number) => (days === 1 ? "1 Tag" : `${days} Tage`),
		waiting: "An, aber NetBird ist auf dieser Maschine nicht verbunden. Es kommt von selbst wieder.",
		stop: "Öffentliches Teilen beenden",
		netbirdDown: "NetBird ist auf dieser Maschine nicht verbunden.",
	},
});
