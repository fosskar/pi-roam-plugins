// The page: Via NetBird in the sheet that makes an invite link, and the thing's Settings with its state and Stop.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { PublicIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { ShareParts } from "@earendil-works/pi-roam/v1/web/things";
import { SharingKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { netbirdSharePlugin } from "./plugin.ts";
import { SharingSettings } from "./settings.tsx";
import { ViaNetbird } from "./via-netbird.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, SharingKind, {
		title: messages.message("kindTitle"),
		icon: PublicIcon,
		views: [],
		configuration: true,
		settings: { component: SharingSettings, read: ["status", "origin", "until"] },
	});
	self.contribute(ShareParts, [
		{ slot: "invite", part: netbirdSharePlugin.id("via"), order: 50, component: ViaNetbird },
	]);
	self.contribute(Translations, messages.translations);
});
