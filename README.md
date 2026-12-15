# My Browser + Scramjet proxy backend

This folder holds the My Browser single-page browser and a Node backend that
proxies web pages through [Scramjet](https://github.com/MercuryWorkshop/scramjet).

## How it works

- `public/index.html` is My Browser. Its address bar opens
  `https://fern.enzonic.dev/go?url=<page>`, which is served by this backend.
  The full address is used so the same file also works when it is loaded from
  another site, for example a jsDelivr link or a local file.
- `/go` starts the Scramjet controller with the epoxy transport, registers
  `/sw.js`, and loads the page in a frame.
- `server.js` serves the files, the Scramjet engine at `/scramjet/`, the
  controller at `/controller/`, epoxy at `/epoxy/` and the Wisp websocket at
  `/wisp/`.

## Run it locally

```bash
npm install
npm start
```

Open http://localhost:8080. Use `localhost` or `127.0.0.1`, because service
workers need HTTPS on any other host.

## Deploy

The live site runs on Enzonic Deploy. A push to `main` builds it again. The
`Dockerfile` here uses `node:22-alpine` and listens on `8080`.

For a local run you can also put the values in a `.env` file next to
`server.js`. That file is in `.gitignore`, so it never goes to GitHub. A real
environment variable always wins over the file.

Set these env vars on the host:

| Name | Default | Use |
| --- | --- | --- |
| `PORT` | `8080` | Port to listen on. The host sets this. |
| `HOST` | `0.0.0.0` | Bind address. Leave it for containers. |
| `MONGODB_URI` | none | MongoDB connection string for the manga library. Without it the library goes to `data/manga.json`. |
| `MONGODB_DB` | `mybrowser` | Name of the MongoDB database. |
| `TMDB_API_KEY` | a built-in key | TMDB key for the Movies app. The built-in key is used when this is empty. |
| `POLLINATIONS_API_KEY` | none | Key for the AI app, from enter.pollinations.ai/keys. Keep it on the server. |

The health check path is `/healthz`.

## Manga

`/manga.html` is the manga site. My Browser shows it when you pick **Manga** in
the sidebar. The page has a home view with latest and popular titles, a search
box, a title page with a chapter list and a reader with stacked pages.

- Search, titles, chapters and pages come from the MangaDex API.
- Images go through `/api/manga/img`, because browsers can block images from
  another site.
- The library is saved in MongoDB when `MONGODB_URI` is set. Without it the
  server writes `data/manga.json`.
- Some titles are published by partners only. The chapter list tells you when a
  chapter opens on MangaDex instead.

## Minecraft

The Minecraft app has one **Launch Game** button. It opens `/26.3-fixed.html` in
a window. That route serves the Eaglercraft client at the repo root.

## Movies

`/movies.html` is the movies app. My Browser shows it when you pick **Movies**
in the sidebar. The page has a home row of trending shows and films, a ranked
top list, search, a title page with seasons and episodes, and a player.

- Titles and posters come from TMDB. A key is built into `movies/tmdb.js`, so
  the app works for every visitor. Set `TMDB_API_KEY` to use a different key.
  **The repo is public, so the built-in key is public.** Anyone can read it and
  use up its rate limit. Make a new key if that happens.
- Streams come from the scrapers in `movies/` (from [x8rr/movies](https://github.com/x8rr/movies)).
  The p-stream sources need Bun, so they are left out.
- **Risk:** like the original repo, some scrapers run JavaScript from streaming
  sites with `node:vm`. That is not a safety wall. A bad script could read this
  server's settings. Keep no private keys on this host if that is a worry.
- "My list" and "Continue watching" stay in the browser, on this device.

## Music

`/music.html` is the music app. My Browser shows it when you pick **Music** in
the sidebar. It has a home page with mixes, search, album and artist pages, a
saved list, and a player bar. The panels are glass, so the site background
shows through.

- Search, albums, artists and cover art come from Tidal, with the client keys
  from [x8rr/music](https://github.com/x8rr/music). No key is needed.
- Audio is a **30-second preview** from Deezer. The original repo plays full
  songs with `yt-dlp`, which this host does not have. YouTube embeds did not
  play here, so they are not used.
- Liked songs, playlists and recently played stay in the browser, on this
  device.

## AI

`/ai.html` is the AI app. The **AI** button under My Browser apps opens it in a
window. It has chat with models to pick from, saved chats, and an image maker.

- Text, models and images come from [Pollinations](https://gen.pollinations.ai)
  (the `@pollinations/sdk` API).
- **The API key stays on the server.** The page only calls `/api/ai/chat`,
  `/api/ai/models` and `/api/ai/image`, so the key never goes to the browser.
- A site key is stored garbled in `ai.js` so visitors can use the app. That is
  not real encryption: anyone who reads the public repo could recover it. Set
  `POLLINATIONS_API_KEY` on the host to use your own key instead; the host
  value wins and stays fully private.
- Text and images need budget on the Pollinations key.
- Chats stay in the browser, on this device.

## Files

| Path | What it does |
| --- | --- |
| `server.js` | Express server, Scramjet routes, Wisp websocket |
| `public/index.html` | My Browser UI (address bar sends pages to `/go`) |
| `public/go.html`, `public/go.js` | Proxy entry page |
| `public/sw.js` | Scramjet service worker |
| `manga.js` | MangaDex proxy, image proxy and library routes |
| `public/manga.html`, `public/manga.css`, `public/manga.js` | Manga site |
| `movies/` | TMDB routes, stream scrapers and the playback proxy |
| `public/movies.html`, `public/movies.css`, `public/movies.js` | Movies app |
| `music.js` | Tidal search, artwork proxy and preview routes |
| `public/music.html`, `public/music.css`, `public/music.js` | Music app |
| `ai.js` | Pollinations routes (key kept on the server) |
| `public/ai.html`, `public/ai.css`, `public/ai.js` | AI app |
| `26.3-fixed.html` | Minecraft game page (85 MB, repo root) |
| `Dockerfile` | Image for the host |

## Note

This is an open proxy. Anyone who knows the URL can load pages through it.
Keep the address private, and watch the host usage limits.
