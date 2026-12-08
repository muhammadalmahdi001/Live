# MEASUR Live Class frontend (batch L1)

No build step. The browser loads `index.html`, which loads ES modules from `js/` and one stylesheet entry, `app.css`.

```
index.html            shell, fonts preload, manifest
app.css               imports css/tokens, base, components, layout, views, room, compat
sw.js                 delegates to sw-offline.js and sw-push.js (earlier batches)
css/                  design tokens and styles in the "Measured craft" brand
fonts/                Figtree and Fraunces, self-hosted
js/app.js             boot, routes, shell
js/core/              dom builder, api client, router, session, errors, i18n, shortcuts, offline
js/ui/                buttons, chips, fields, tables, tabs, dialogs, menus, charts, palette
js/layout/shell.js    sidebar, top bar, search, notifications
js/views/             pages by role; views/admin/ holds the administration tabs
js/room/              classroom: stage, controls, tabs, device test, replay player
js/locales/           English and Kiswahili
js/live, js/shared    browser modules from earlier batches (kept and used by the room)
js/smartkit.js        renders backend catalog features as cards (kept)
```

Wiring check: `node tools/frontend-wiring.mjs` boots the server in memory and proves every API call in `js/` has a matching backend route. It writes `frontend/WIRING.json`.

Formatting: Prettier with `.prettierrc.json` at the repo root.


## Batch L2 (learner experience)

New code lives in `js/learn/` (shared helpers, `lib/` for pure logic), `js/views/learn/` (screens), `js/room/` (captions, My notes,
phone dock), `css/learn.css`, `css/contrast.css`, `css/print.css`, and `js/locales/learn-sw.js` (Kiswahili). Screens use
`lt('English sentence')` for text: the English is the key, and a missing Kiswahili entry shows English. See `BATCH_L2.md`.
