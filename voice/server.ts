// The server facet: the page's calls and the route a recording comes in by, handed on to the speech servers.
// A recording takes a request of its own, as the page's link carries messages of a megabyte at most.
import {
	allow,
	type Ctx,
	constant,
	contribute,
	defineFacet,
	deny,
	type FacetHost,
	forbidden,
	type PiRoamPrincipal,
	reportError,
} from "@earendil-works/pi-roam/v1";
import { Http, type HttpRequest, type HttpResponse } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { RECORDING_MAX } from "./config.ts";
import { Speech } from "./contract.ts";
import { voicePlugin } from "./plugin.ts";
import { SPEECH_SERVERS, type SpeechServers, wholeBody } from "./speech-servers.ts";

const RECORDING_PATH = voicePlugin.route("recording");
const NOT_PERSON = deny("voice: only a person speaks");

/** How long a speech server may take: the first call after a restart loads its model. */
const TIMEOUT_MS = 120_000;
const within = (ctx: Ctx) =>
	AbortSignal.any([AbortSignal.timeout(TIMEOUT_MS), ...(ctx.abortSignal === undefined ? [] : [ctx.abortSignal])]);

export default defineFacet((host) => serveSpeech(host));

export function serveSpeech(host: FacetHost<PiRoamPrincipal>, servers: SpeechServers = SPEECH_SERVERS): void {
	host.serve(
		Speech,
		() => ({
			recording: async (_args, ctx) => {
				const { principal } = ctx;
				if (principal?.kind !== "person" || principal.signIn === undefined)
					throw forbidden("voice: recording needs a person's sign-in");
				const signIns = await ctx.get(SignIns, {});
				return { url: (await signIns.urlToken({ signIn: principal.signIn, path: RECORDING_PATH }, ctx)).url };
			},
			say: async ({ text, voice, speed }, ctx) => ({
				mp3: (await servers.say(text, voice, speed, within(ctx))).toString("base64"),
			}),
			voices: async (_args, ctx) => await servers.voices(within(ctx)),
		}),
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({ person: principal.person }) : NOT_PERSON),
		},
	);
	contribute(host, voicePlugin.id("recordings"), (self) => {
		self.contribute(Http, {
			// Spoken answers play from the bytes the page got.
			csp: { "media-src": ["blob:"] },
			routes: { [`PUT ${RECORDING_PATH}`]: { handler: (request, ctx) => heard(request, servers, ctx) } },
		});
	});
}

async function heard(request: HttpRequest, servers: SpeechServers, ctx: Ctx): Promise<HttpResponse> {
	const principal = ctx.principal as PiRoamPrincipal | undefined;
	if (principal?.kind !== "person") return { kind: "error", status: 403 };
	const recording = await wholeBody(request.body(RECORDING_MAX));
	try {
		return { kind: "json", value: { text: await servers.transcribe(recording, within(ctx)) } };
	} catch (error) {
		reportError("voice: a recording could not be transcribed", error, ctx);
		return { kind: "error", status: 502 };
	}
}
