# Notifications

Desktop notifications from the browser when a session needs you, finishes or fails while you are not looking at Pi.

- **Turn it on** per browser: your settings, Notifications, "Notify me in this browser". The browser then asks for its
  permission. "Send a test" shows one.
- **Needs you** is a new request in your Inbox (a question, an approval), **Finished** a new answer you have not read,
  **Failed** a run that failed. A press opens the session.
- Nothing shows while the Pi page has the focus.

## Limits

- Pi must be open in a tab, in the background too: there is no push to a closed browser.
- The page needs HTTPS or localhost. Chrome on Android shows none.
- With Pi in two windows, the one in the background notifies while you look at the other.

## Develop

```sh
npm install --ignore-scripts
npm run format
npm run check
npm test
npm run test:page
```
