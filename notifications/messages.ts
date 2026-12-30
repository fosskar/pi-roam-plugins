// The plugin's texts people read.
import { notificationsPlugin } from "./plugin.ts";

export const messages = notificationsPlugin.messages({
	en: {
		title: "Notifications",
		enable: "Notify me in this browser",
		about: "When a session needs you, finishes or fails while you are not looking at Pi. Pi must stay open in a tab.",
		blocked: "This browser blocks notifications from Pi. Allow them in its site settings, then reload the page.",
		unsupported: "This browser can't show notifications here.",
		test: "Send a test",
		testBody: "Notifications work.",
		needs: "Needs you",
		done: "Finished",
		failed: "Failed",
	},
	de: {
		title: "Benachrichtigungen",
		enable: "In diesem Browser benachrichtigen",
		about: "Wenn eine Sitzung dich braucht, fertig ist oder fehlschlägt, während du nicht auf Pi schaust. Pi muss in einem Tab offen bleiben.",
		blocked:
			"Dieser Browser blockiert Benachrichtigungen von Pi. Erlaube sie in seinen Website-Einstellungen und lade die Seite neu.",
		unsupported: "Dieser Browser kann hier keine Benachrichtigungen zeigen.",
		test: "Test senden",
		testBody: "Benachrichtigungen funktionieren.",
		needs: "Braucht dich",
		done: "Fertig",
		failed: "Fehlgeschlagen",
	},
});
