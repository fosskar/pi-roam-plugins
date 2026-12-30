# Voice

Hands-free live voice mode in sessions, dictation in every message box, and answers read aloud with your own speech servers.

- **Live voice (inside a session)**: tap the microphone beside Send to start a hands-free voice conversation.
  - Speaks with automatic voice-activity detection (VAD) and sends after your configured pause.
  - Streams assistant answers aloud sentence-by-sentence as they arrive, leaving out code blocks.
  - Supports acoustic barge-in, tapping the animated orb to interrupt, and English/German stop commands ("stop", "stopp", "wait", "warte", …).
  - Keeps the screen awake via Wake Lock while active and includes Mute and Exit controls.
- **Dictate (outside a session)**: in start composers, press the microphone, speak, and press ✓ to insert text at the caret without sending. × drops the recording.
- **Read aloud**: the speaker under any finished answer; press again to stop. Code blocks are left out.
- **Your settings, Voice**: choose the voice, speaking speed, and pause before sending (0.6 s – 2.0 s), per browser.

Recordings go from the browser to Pi's server and on to `stt.nx3.eu`, text to `tts.nx3.eu` (`config.ts`). Nothing is
kept, and nothing leaves your servers. Only people signed in to this Pi can use it.

## Limits

- The microphone needs HTTPS or localhost.
- The speech server writes names it doesn't know as they sound ("Nick's box" for nixbox).

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```
