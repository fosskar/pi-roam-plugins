// The page facet: the microphone in every message box, Read aloud under every answer, and the voice's settings.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, pageHold } from "@earendil-works/pi-roam/v1/web";
import { preferenceSection } from "@earendil-works/pi-roam/v1/web/preferences";
import { AnswerFoot, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { SpokenAnswerFoot } from "./answer-foot.tsx";
import { VoiceHold } from "./hold.tsx";
import { MicIcon } from "./icons.tsx";
import { messages } from "./messages.ts";
import { MicButton } from "./mic-button.tsx";
import { voicePlugin } from "./plugin.ts";
import { VoiceSettings } from "./settings.tsx";

export default defineFacet((_host, self) => {
	pageHold(self, VoiceHold);
	composerPart(self, { slot: "controls", part: voicePlugin.id("dictate"), component: MicButton });
	self.contribute(Components, [componentOf(AnswerFoot, SpokenAnswerFoot, { replaces: true })]);
	preferenceSection(self, {
		name: "voice",
		title: messages.message("title"),
		icon: MicIcon,
		component: VoiceSettings,
	});
	self.contribute(Translations, messages.translations);
});
