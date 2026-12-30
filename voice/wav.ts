// Pure PCM16 WAV encoder with resampling to 16 kHz mono for speech-to-text.

const WAV_HEADER_BYTES = 44;
const CHANNELS = 1;
const BITS_PER_SAMPLE = 16;
const BYTES_PER_SAMPLE = BITS_PER_SAMPLE / 8;

function writeAscii(view: DataView, offset: number, text: string): void {
	for (let i = 0; i < text.length; i++) {
		view.setUint8(offset + i, text.charCodeAt(i));
	}
}

function resample(samples: Float32Array, sampleRate: number, targetRate: number): Float32Array {
	if (samples.length === 0 || sampleRate === targetRate) return samples;
	const ratio = sampleRate / targetRate;
	const length = Math.floor(samples.length / ratio);
	const out = new Float32Array(length);
	if (sampleRate > targetRate) {
		// Box-filter averaging reduces aliasing when downsampling.
		for (let i = 0; i < length; i++) {
			const start = Math.floor(i * ratio);
			const end = Math.min(samples.length, Math.floor((i + 1) * ratio));
			let sum = 0;
			let count = 0;
			for (let j = start; j < end; j++) {
				sum += samples[j]!;
				count++;
			}
			out[i] = count > 0 ? sum / count : 0;
		}
	} else {
		// Linear interpolation when upsampling.
		for (let i = 0; i < length; i++) {
			const pos = i * ratio;
			const index = Math.floor(pos);
			const frac = pos - index;
			const a = samples[index] ?? 0;
			const b = samples[Math.min(index + 1, samples.length - 1)] ?? a;
			out[i] = a + (b - a) * frac;
		}
	}
	return out;
}

/** Downsamples `samples` to mono PCM16 WAV at `targetRate` (default 16 kHz). */
export function encodeWav(samples: Float32Array, sampleRate: number, targetRate = 16_000): Blob {
	const resampled = resample(samples, sampleRate, targetRate);
	const dataBytes = resampled.length * BYTES_PER_SAMPLE;
	const buffer = new ArrayBuffer(WAV_HEADER_BYTES + dataBytes);
	const view = new DataView(buffer);

	// RIFF chunk descriptor
	writeAscii(view, 0, "RIFF");
	view.setUint32(4, 36 + dataBytes, true);
	writeAscii(view, 8, "WAVE");

	// fmt sub-chunk
	writeAscii(view, 12, "fmt ");
	view.setUint32(16, 16, true); // PCM fmt chunk size
	view.setUint16(20, 1, true); // AudioFormat = 1 (PCM)
	view.setUint16(22, CHANNELS, true);
	view.setUint32(24, targetRate, true);
	view.setUint32(28, targetRate * CHANNELS * BYTES_PER_SAMPLE, true); // ByteRate
	view.setUint16(32, CHANNELS * BYTES_PER_SAMPLE, true); // BlockAlign
	view.setUint16(34, BITS_PER_SAMPLE, true);

	// data sub-chunk
	writeAscii(view, 36, "data");
	view.setUint32(40, dataBytes, true);

	for (let i = 0; i < resampled.length; i++) {
		const clamped = Math.max(-1, Math.min(1, resampled[i]!));
		const pcm = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
		view.setInt16(WAV_HEADER_BYTES + i * BYTES_PER_SAMPLE, pcm, true);
	}

	return new Blob([buffer], { type: "audio/wav" });
}
