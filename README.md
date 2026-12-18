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
| `OPENROUTER_API_KEY` | none | Key for the AI app. The AI relay reads it from the host environment. Never put it in a file. |
| `MODEL` | `meta/muse-ember-1.1:free` | Optional. The free vision model the AI relay uses. |
| `ALLOWED_ORIGIN` | `*` | Optional. Limit AI relay calls to one site, e.g. `https://fern.enzonic.dev`. |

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

## Anime

The **Anime** button in the sidebar opens AniCult
(https://github.com/aluukill/AniCult) through the Scramjet proxy at
`/go?url=https://anicult.vercel.app/`. The page loads only when you pick Anime.
The catalog comes from AniList, and playback uses public embed players. This app
has no key and no server route.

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
- The full **Now Playing** screen opens from the cover in the now panel, the
  cover in the bottom bar, or the chevron button. It shows big cover art, the
  controls, the seek bar, volume and the lyrics.
- Lyrics come from [LRCLIB](https://lrclib.net) through `/api/music/lyrics`.
  Synced lyrics follow the preview. Deezer previews start at 0:30 of the song
  (short songs use their last 30 seconds), so the lyrics use that offset. Use
  the **−** and **+** buttons beside the Lyrics heading to move the lyrics one
  second if a song is out of time.
- The right **now** panel is hidden on narrow windows. The **Now Playing**
  button in the bottom bar (and the bar cover) opens the full screen there too.

## AI

`/ai.html` is the AI app. The **AI** button under My Browser apps opens it in a
window. It has streamed chat, an image attach button, screen sharing, saved
chats and a status box. The page is clear, so the forest shows through its glass
panels. It shows a dark background when opened on its own.

The AI page does not hold an API key. It sends chat requests to the relay in
`relay/server.js`, which holds the key in its environment.

- By default the relay runs inside this server at `/api/ai/chat` and
  `/api/ai/health`. Set `OPENROUTER_API_KEY` in the host environment and the AI
  works on every device with no address to paste.
- `RELAY_URL` at the top of `public/ai.js` is empty for that. To use a relay on
  another host, paste its address there (no slash at the end).
- The relay folder can also run on its own: `npm install && npm start` in
  `relay/`. It takes `OPENROUTER_API_KEY`, `MODEL`, `ALLOWED_ORIGIN`, `PORT` and
  `RATE_LIMIT` (default 20 requests a minute per IP).
- Image making is not part of this app any more. The image button attaches a
  picture to your question instead.
- Chats stay in the browser, on this device.

## Themes

Settings > Appearance has a **Theme** card. It changes the whole look: the
background, glow, mist, glass and accent color. The themes are Forest
(default), Black & Red, Black & Pink, Black & Violet, Black & Gold, Black &
Blue and Black & White. The AI and Playground pages use the same accent colors.

The **Anime** button opens `https://www.aniraku.tech/` in an app view through
the `/go` proxy.

## Wallpapers

The **Wallpapers** app opens from the three-dot menu at the top right of the top bar. It has one custom wallpaper for each theme:

| Theme | Wallpaper |
| --- | --- |
| Forest | Fern Grove |
| Black & Red | Ember |
| Black & Pink | Sakura |
| Black & Violet | Violet Haze |
| Black & Gold | Golden Hour |
| Black & Blue | Glacier |
| Black & White | Noir |

With **Follow theme** on (default), the background switches to the wallpaper of
the theme you pick in Settings. Turn it off to keep one wallpaper for all
themes. The **Default scene** card goes back to the animated forest scene
(Forest theme) or the plain theme background. A background set in Settings >
Appearance > Background is not changed when you switch theme; pick a
wallpaper card to replace it. The wallpaper files are SVGs in
`public/wallpapers/`.

## History and bookmarks

The **three-dot menu** at the top right of the top bar has **History**, **Bookmarks** and **Wallpapers**.

- **History** opens a tab with the pages you open through the proxy, newest first. It shows the page title, the address and the time. You can search it, remove one page, or clear all.
- **Bookmarks**: when a web page is open, click the star beside the address bar to save it. Click the star again to remove it.
- Both pages are saved in the browser on this device (`fern.history` and `fern.bookmarks` in localStorage). History keeps the last 300 pages.

## Files

| Path | What it does |
| --- | --- |
| `server.js` | Express server, Scramjet routes, Wisp websocket |
| `public/index.html` | My Browser UI, themes; the address bar shows the open page address and sends new addresses to `/go` |
| `public/go.html`, `public/go.js` | Proxy entry page |
| `public/sw.js` | Scramjet service worker |
| `manga.js` | MangaDex proxy, image proxy and library routes |
| `public/manga.html`, `public/manga.css`, `public/manga.js` | Manga site |
| `movies/` | TMDB routes, stream scrapers and the playback proxy |
| `public/movies.html`, `public/movies.css`, `public/movies.js` | Movies app |
| `music.js` | Tidal search, artwork proxy and preview routes |
| `public/music.html`, `public/music.css`, `public/music.js` | Music app |
| `relay/` | Small AI relay (Express, one file). Runs inside `server.js` at `/api/ai`, or on its own. |
| `public/ai.html`, `public/ai.css`, `public/ai.js` | AI app (clear glass page, forest shows through) |
| `public/playground.html`, `public/playground.css`, `public/playground.js` | HTML playground: edit HTML, CSS and JS, live preview. Replaces the old Code app. |
| `public/wallpapers.html`, `public/wallpapers.css`, `public/wallpapers.js` | Wallpapers app: one wallpaper for each theme |
| `public/wallpapers/*.svg` | Theme wallpapers (forest, red, pink, violet, gold, ice, mono) |
| `26.3-fixed.html` | Minecraft game page (85 MB, repo root) |
| `Dockerfile` | Image for the host |

## Note

This is an open proxy. Anyone who knows the URL can load pages through it.
Keep the address private, and watch the host usage limits.
