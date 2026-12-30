// The page facet: draws the Coding app's sidebar list. Its rows' menus, its foot and its marks stay Pi's own.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, pageHold } from "@earendil-works/pi-roam/v1/web";
import { RailView } from "@earendil-works/pi-roam/v1/web/coding";
import { NewSessionHold } from "./last-session.ts";
import { LiveRail } from "./live-rail.tsx";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(RailView, LiveRail, { replaces: true })]);
	pageHold(self, NewSessionHold);
	self.contribute(Translations, messages.translations);
});
