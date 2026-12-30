// The page facet: the Homelab app, its Home tile and alert badge, the things' titles, `@machine`, the change request's form, the texts.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, ComputerIcon, LanIcon, pageHold, requestForm, thingPage } from "@earendil-works/pi-roam/v1/web";
import { homePart } from "@earendil-works/pi-roam/v1/web/home";
import { mentionType } from "@earendil-works/pi-roam/v1/web/mentions";
import { AppSwitch, HomelabTile } from "./app-switch.tsx";
import { ChangeForm } from "./change-request.tsx";
import { ChangeRequest, DeskKind, FleetKind, HomelabApp, MachineMention } from "./contract.ts";
import { HomelabAppView } from "./homelab-app.tsx";
import { MachineSource } from "./machine-mention.tsx";
import { messages } from "./messages.ts";
import { homelabPlugin } from "./plugin.ts";
import { homelabRoute } from "./route.ts";

export default defineFacet((_host, self) => {
	appView(self, {
		id: HomelabApp,
		title: messages.message("app"),
		icon: LanIcon,
		component: HomelabAppView,
		route: homelabRoute,
	});
	thingPage(self, FleetKind, { title: messages.message("app"), icon: LanIcon, views: [] });
	thingPage(self, DeskKind, { title: messages.message("desk"), icon: LanIcon, views: [] });
	pageHold(self, AppSwitch);
	homePart(self, { slot: "tile", part: homelabPlugin.id("home-tile"), component: HomelabTile });
	mentionType(self, MachineMention, {
		title: messages.message("machines"),
		icon: ComputerIcon,
		source: MachineSource,
		describe: () => messages.message("machine"),
	});
	requestForm(self, ChangeRequest, ChangeForm, { icon: LanIcon });
	self.contribute(Translations, messages.translations);
});
