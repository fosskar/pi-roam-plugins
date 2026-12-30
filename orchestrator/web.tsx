import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { AppsIcon, appView, homePath, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type HomeTileProps, homePart, type PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { useLayoutEffect } from "react";
import { Orchestrator } from "./app.tsx";
import { messages } from "./messages.ts";
import { OrchestratorApp, orchestratorPlugin } from "./plugin.ts";

const ORCHESTRATOR_GLYPH: PixelGlyph = {
	columns: 5,
	cells: [
		[0, 0, "coral"],
		[1, 1, "coral"],
		[0, 4, "blue"],
		[1, 3, "blue"],
		[2, 2, "yellow"],
		[3, 1, "yellow"],
		[4, 0, "yellow"],
		[3, 3, "cyan"],
		[4, 4, "cyan"],
	],
};

export function OrchestratorTile({ onTile }: HomeTileProps) {
	const { t } = useMessages(messages);
	const title = t("title");
	useLayoutEffect(() => {
		onTile({ title, glyph: ORCHESTRATOR_GLYPH, path: homePath([], OrchestratorApp) });
	}, [onTile, title]);
	return null;
}

export default defineFacet((_host, self) => {
	appView(self, { id: OrchestratorApp, title: messages.message("title"), icon: AppsIcon, component: Orchestrator });
	homePart(self, { slot: "tile", part: orchestratorPlugin.id("home-tile"), component: OrchestratorTile });
	self.contribute(Translations, messages.translations);
});
