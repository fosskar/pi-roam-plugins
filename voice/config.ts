// Where the speech servers are (nixfiles: `stt-server`, `tts-server`), and what is asked of them.
export const STT = "https://stt.nx3.eu";
export const TTS = "https://tts.nx3.eu";

/** The longest recording taken: about an hour of speech as browsers record it. */
export const RECORDING_MAX = 25 * 1024 * 1024;

/** The most text of one call to speak. */
export const PIECE_MAX = 1000;
