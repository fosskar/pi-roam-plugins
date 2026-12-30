# Session titles

Names each new session with a short title in place of its first message's first words.

- When the first message goes out, the session's own model is also asked for a title. That is one small extra request,
  counted in the session's usage. The answer never waits for it.
- A name someone gave the session stays. A message of up to 30 characters stays the name as it is.
- An older session still named by its first message gets its title with its next message.
- If the model can't be reached, the first words stay.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
```
