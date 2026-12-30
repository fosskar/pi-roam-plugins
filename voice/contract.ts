// What the page asks of the server: the speech servers' addresses stay there, and only a signed-in person reaches them.
import {
	arr,
	bool,
	method,
	num,
	obj,
	PersonId,
	Server,
	Session,
	SessionId,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { PIECE_MAX } from "./config.ts";
import { voicePlugin } from "./plugin.ts";

export const Voices = obj({ own: arr(str()), presets: arr(str()) });
export type Voices = Static<typeof Voices>;

export const Speech = voicePlugin.remote("speech", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	state: {},
	methods: {
		/** Where the page puts one recording (`PUT`, its bytes as the body); it answers `{ text }`. */
		recording: method(obj({}), obj({ url: str() })),
		/** `text` spoken, as base64 MP3. */
		say: method(
			obj({ text: str({ min: 1, max: PIECE_MAX }), voice: str({ max: 100 }), speed: num() }),
			obj({ mp3: str() }),
		),
		voices: method(obj({}), Voices),
	},
});

/** Whether live hands-free voice mode is active for a conversation on its session worker. */
export const VoiceMode = voicePlugin.remote("mode", {
	version: 1,
	params: { session: SessionId, conversation: ConversationKey },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({ person: PersonId }),
	state: { active: bool() },
	methods: {
		set: method(obj({ active: bool() })),
	},
});
