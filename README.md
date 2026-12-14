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

Set these env vars on the host:

| Name | Default | Use |
| --- | --- | --- |
| `PORT` | `8080` | Port to listen on. The host sets this. |
| `HOST` | `0.0.0.0` | Bind address. Leave it for containers. |

The health check path is `/healthz`.

## Files

| Path | What it does |
| --- | --- |
| `server.js` | Express server, Scramjet routes, Wisp websocket |
| `public/index.html` | My Browser UI (address bar sends pages to `/go`) |
| `public/go.html`, `public/go.js` | Proxy entry page |
| `public/sw.js` | Scramjet service worker |
| `Dockerfile` | Image for the host |

## Note

This is an open proxy. Anyone who knows the URL can load pages through it.
Keep the address private, and watch the host usage limits.
