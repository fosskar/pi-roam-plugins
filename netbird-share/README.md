# Share via NetBird

Public invite links to this Pi through your own NetBird proxy, beside the normal Share, which stays as it is.

## For people

- **Share → Create link**: turn on **Via NetBird**, then make the link as always. Name, role, uses, validity and group are
  Pi's own; only the link's address differs. The switch is for Admins of Pi, and is off again for the next link.
- The link is listed and revoked under **Share by link**, as any other. **Show link** there shows it at the Pi's normal
  address: copy the public one when it is made.
- **Sharing stays on for** 1, 7 or 30 days, chosen beside the switch; it survives restarts, and a later link never makes it
  end sooner. A public link works until its own validity or sharing ends, whichever comes first.
- **Stop public sharing** (Settings → Share via NetBird) closes the address and cuts guests off at once. Turned on again,
  links still valid work again. Guests keep their role in Pi: remove them on Share.

## How it works

A permanent service in NetBird publishes a gate, never Pi itself. The gate listens on NetBird's address only while
sharing is on, and answers 404 to everyone
without a door key. A public link is `https://<host>/s/<door key>#/<invite token>`: the gate keeps the key as a cookie
(30 days) and leads to Pi's invite page. The token stays in the browser, so no proxy logs it. Pi's own sign-in routes
are never passed on.

The machine's side is the `pi-roam` feature of nixfiles, which writes `/etc/pi-roam-share.json` (origin, port, interface).
The service itself is made once in NetBird's dashboard: the origin's host, HTTP, to this machine at that port.

Agents get no tool from this plugin.
