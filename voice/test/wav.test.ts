// PCM16 WAV encoder: valid RIFF/WAVE header, downsampling to 16 kHz mono, and clamping.
import assert from "node:assert/strict";
import { it } from "node:test";
import { encodeWav } from "../wav.ts";

function ascii(view: DataView, offset: number, length: number): string {
	let out = "";
	for (let i = 0; i < length; i++) out += String.fromCharCode(view.getUint8(offset + i));
	return out;
}

it("writes a valid 16 kHz mono PCM16 RIFF/WAVE header and downsamples from 48 kHz", async () => {
	// 0.5 seconds at 48 kHz -> 8,000 samples at 16 kHz
	const samples = new Float32Array(24_000);
	for (let i = 0; i < samples.length; i++) {
		samples[i] = Math.sin((2 * Math.PI * 440 * i) / 48_000) * 0.5;
	}

	const blob = encodeWav(samples, 48_000);
	assert.equal(blob.type, "audio/wav");

	const buf = await blob.arrayBuffer();
	const view = new DataView(buf);
	const expectedSamples = 8_000;
	const expectedDataBytes = expectedSamples * 2;

	assert.equal(buf.byteLength, 44 + expectedDataBytes);
	assert.equal(ascii(view, 0, 4), "RIFF");
	assert.equal(view.getUint32(4, true), 36 + expectedDataBytes);
	assert.equal(ascii(view, 8, 4), "WAVE");
	assert.equal(ascii(view, 12, 4), "fmt ");
	assert.equal(view.getUint32(16, true), 16);
	assert.equal(view.getUint16(20, true), 1); // PCM
	assert.equal(view.getUint16(22, true), 1); // mono
	assert.equal(view.getUint32(24, true), 16_000); // sample rate
	assert.equal(view.getUint32(28, true), 32_000); // byte rate
	assert.equal(view.getUint16(32, true), 2); // block align
	assert.equal(view.getUint16(34, true), 16); // bits per sample
	assert.equal(ascii(view, 36, 4), "data");
	assert.equal(view.getUint32(40, true), expectedDataBytes);
});

it("passes through 16 kHz samples without resampling and clamps out-of-range values", async () => {
	const samples = new Float32Array([-2.0, -1.0, 0, 0.5, 1.0, 2.0]);
	const blob = encodeWav(samples, 16_000);
	const buf = await blob.arrayBuffer();
	const view = new DataView(buf);

	assert.equal(buf.byteLength, 44 + samples.length * 2);
	assert.equal(view.getInt16(44, true), -32768);
	assert.equal(view.getInt16(46, true), -32768);
	assert.equal(view.getInt16(48, true), 0);
	assert.equal(view.getInt16(50, true), Math.round(0.5 * 0x7fff));
	assert.equal(view.getInt16(52, true), 32767);
	assert.equal(view.getInt16(54, true), 32767);
});

it("handles empty input cleanly", async () => {
	const blob = encodeWav(new Float32Array(0), 48_000);
	const buf = await blob.arrayBuffer();
	const view = new DataView(buf);

	assert.equal(buf.byteLength, 44);
	assert.equal(view.getUint32(4, true), 36);
	assert.equal(view.getUint32(40, true), 0);
});

it("supports custom target sample rate", async () => {
	const samples = new Float32Array(44_100);
	const blob = encodeWav(samples, 44_100, 8_000);
	const buf = await blob.arrayBuffer();
	const view = new DataView(buf);

	assert.equal(view.getUint32(24, true), 8_000);
	assert.equal(view.getUint32(28, true), 16_000);
	assert.equal(buf.byteLength, 44 + 8_000 * 2);
});
