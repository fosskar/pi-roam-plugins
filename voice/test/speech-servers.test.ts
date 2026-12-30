// The calls to the speech servers: a recording as they take it, and a refusal said plainly.
import assert from "node:assert/strict";
import { it } from "node:test";
import { transcribe, wholeBody } from "../speech-servers.ts";

it("puts a body together from its chunks", async () => {
	async function* chunks() {
		yield new Uint8Array([1, 2]);
		yield new Uint8Array([3]);
	}
	assert.deepEqual([...new Uint8Array(await (await wholeBody(chunks())).arrayBuffer())], [1, 2, 3]);
});

it("hands a recording on as a file, and says which status refused it", async (test) => {
	let sent: FormData | undefined;
	let status = 200;
	test.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
		sent = init.body as FormData;
		return Response.json({ text: " Hello. " }, { status });
	});
	assert.equal(await transcribe(new Blob(["x"]), AbortSignal.timeout(1_000)), "Hello.");
	assert.ok(sent?.get("file") instanceof Blob);
	status = 500;
	await assert.rejects(transcribe(new Blob(["x"]), AbortSignal.timeout(1_000)), /answered 500/);
});
