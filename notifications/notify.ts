// The browser's own notifications.
import { notificationsPlugin } from "./plugin.ts";

export type Permission = NotificationPermission | "unsupported";

export function permission(): Permission {
	return "Notification" in window && window.isSecureContext ? Notification.permission : "unsupported";
}

/** Shows a notification; a press brings this tab to the front, then calls `open`. */
export function show(title: string, body: string, key: string, open?: () => void): void {
	if (permission() !== "granted") return;
	let shown: Notification;
	try {
		// The same tag from another tab replaces it, silently.
		shown = new Notification(title, { body, tag: `${notificationsPlugin.id("news")}:${key}` });
	} catch {
		// Chrome on Android has the API but allows it to service workers only.
		return;
	}
	shown.onclick = () => {
		window.focus();
		shown.close();
		open?.();
	};
}
