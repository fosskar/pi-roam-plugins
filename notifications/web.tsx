// The page facet: the watch for the page's life, and its section in the person's own settings.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { pageHold } from "@earendil-works/pi-roam/v1/web";
import { preferenceSection } from "@earendil-works/pi-roam/v1/web/preferences";
import { BellIcon } from "./icon.tsx";
import { messages } from "./messages.ts";
import { NotificationSettings } from "./settings.tsx";
import { NotificationsHold } from "./watch.tsx";

export default defineFacet((_host, self) => {
	pageHold(self, NotificationsHold);
	preferenceSection(self, {
		name: "notifications",
		title: messages.message("title"),
		icon: BellIcon,
		component: NotificationSettings,
	});
	self.contribute(Translations, messages.translations);
});
