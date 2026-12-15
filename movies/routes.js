import { Router } from "express";
import { Readable } from "node:stream";
import { tmdb } from "./tmdb.js";
import { PROVIDERS, childUrl, scrapeAll, upstreamHeaders } from "./providers.js";

/* Movie and TV routes, taken from x8rr/movies and changed to run on Node.
   The stream scrapers are the same. The p-stream sources need Bun, so they
   are not included. */

const router = Router();

const IMG_SIZES = new Set(["w200", "w300", "w500", "w780", "w1280", "original"]);
const IMG_BASE = process.env.TMDB_IMG_BASE || "https://image.tmdb.org/t/p";

// Posters and backdrops come through this server: the page runs inside My
// Browser, where a browser can block images from another site.
router.get("/img", async (req, res) => {
	const p = String(req.query.p || "");
	const size = IMG_SIZES.has(String(req.query.s)) ? String(req.query.s) : "w500";
	if (!/^\/[A-Za-z0-9._-]+\.(jpg|jpeg|png|webp)$/.test(p)) return res.status(400).end();
	try {
		const reply = await fetch(`${IMG_BASE}/${size}${p}`, { signal: AbortSignal.timeout(15000) });
		if (!reply.ok) return res.status(reply.status).end();
		res.setHeader("Content-Type", reply.headers.get("content-type") || "image/jpeg");
		res.setHeader("Cache-Control", "public, max-age=86400");
		const bytes = Buffer.from(await reply.arrayBuffer());
		res.send(bytes);
	} catch (e) {
		res.status(502).end();
	}
});

const UA =
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function fail(res, err) {
	const status = err?.status && err.status >= 400 && err.status < 600 ? err.status : 500;
	res.status(status).json({ error: err?.message || String(err) });
}

router.get("/config", (_req, res) => {
	res.json({
		tmdb: Boolean(process.env.TMDB_API_KEY),
		providers: PROVIDERS.map(({ id, name }) => ({ id, name })),
	});
});

router.get("/sources", (_req, res) => {
	res.json({ custom: PROVIDERS.map(({ id, name }) => ({ id, name })) });
});

router.get("/search/:type", async (req, res) => {
	const { type } = req.params;
	const { query, page } = req.query;
	if (!query) return res.status(400).json({ error: "query required" });
	if (!["movie", "tv", "multi"].includes(type)) return res.status(400).json({ error: "type must be movie, tv or multi" });
	try {
		res.json(await tmdb(type === "multi" ? "/search/multi" : `/search/${type}`, { query, page }));
	} catch (e) {
		fail(res, e);
	}
});

router.get("/trending/:type/:window", async (req, res) => {
	const { type, window } = req.params;
	if (!["all", "movie", "tv"].includes(type) || !["day", "week"].includes(window)) {
		return res.status(400).json({ error: "bad trending type or window" });
	}
	try {
		res.json(await tmdb(`/trending/${type}/${window}`, { page: req.query.page }));
	} catch (e) {
		fail(res, e);
	}
});

router.get("/top/:type", async (req, res) => {
	if (!["movie", "tv"].includes(req.params.type)) return res.status(400).json({ error: "type must be movie or tv" });
	try {
		res.json(await tmdb(`/${req.params.type}/top_rated`, { page: req.query.page }));
	} catch (e) {
		fail(res, e);
	}
});

router.get("/movie/:id", async (req, res) => {
	try {
		res.json(await tmdb(`/movie/${req.params.id}`, { append_to_response: "external_ids" }));
	} catch (e) {
		fail(res, e);
	}
});

router.get("/tv/:id", async (req, res) => {
	try {
		res.json(await tmdb(`/tv/${req.params.id}`, { append_to_response: "external_ids" }));
	} catch (e) {
		fail(res, e);
	}
});

router.get("/tv/:id/season/:season", async (req, res) => {
	try {
		res.json(await tmdb(`/tv/${req.params.id}/season/${req.params.season}`));
	} catch (e) {
		fail(res, e);
	}
});

// Short-lived cache: repeat plays are instant and we hit rate-limited sites less.
const CACHE_TTL = 20 * 60 * 1000;
const CACHE_MAX = 200;
const cache = new Map();

async function scrape(type, tmdbId, season, episode) {
	const key = [type, tmdbId, season, episode].join(":");
	const hit = cache.get(key);
	if (hit && Date.now() - hit.at < CACHE_TTL) return hit.streams;

	const store = (streams) => {
		if (!streams.length) return;
		cache.delete(key);
		cache.set(key, { at: Date.now(), streams });
		if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
	};
	const streams = await scrapeAll(type, tmdbId, season, episode, PROVIDERS, store);
	store(streams);
	return streams;
}

router.get("/stream/movie/:tmdbId", async (req, res) => {
	try {
		res.json({ streams: await scrape("movie", req.params.tmdbId) });
	} catch (e) {
		fail(res, e);
	}
});

router.get("/stream/tv/:tmdbId/:season/:episode", async (req, res) => {
	const { tmdbId, season, episode } = req.params;
	try {
		res.json({ streams: await scrape("tv", tmdbId, season, episode) });
	} catch (e) {
		fail(res, e);
	}
});

const BLOCKED_HEADERS = new Set(["host", "content-length", "connection", "range"]);
const PASS_HEADERS = ["content-type", "content-length", "content-range", "accept-ranges"];

// A stream's `headers` are sent on every upstream request; a null value removes a
// default header instead (some CDNs reject any Referer at all).
function parseHeaders(raw) {
	if (!raw) return {};
	try {
		const h = JSON.parse(raw);
		return Object.fromEntries(
			Object.entries(h).filter(
				([k, v]) => (typeof v === "string" || v === null) && !BLOCKED_HEADERS.has(k.toLowerCase()),
			),
		);
	} catch {
		return {};
	}
}

// Proxy endpoint: solves CORS for HLS streams and rewrites playlist links.
router.get("/proxy", async (req, res) => {
	const url = req.query.url;
	if (!url) return res.status(400).json({ error: "url required" });

	const ac = new AbortController();
	res.on("close", () => ac.abort());

	try {
		const headers = upstreamHeaders(url, parseHeaders(req.query.headers));
		if (req.headers.range) headers.Range = req.headers.range;

		const r = await fetch(url, { headers, signal: ac.signal, redirect: "follow" });
		if (!r.ok) return res.status(r.status).end();

		const ct = r.headers.get("content-type") || "";
		res.setHeader("Access-Control-Allow-Origin", "*");

		// Many hosts serve playlists without .m3u8 or an mpegurl type, so sniff the first bytes.
		const reader = r.body?.getReader();
		const first = reader ? await reader.read() : { done: true };
		const head = first.value ? new TextDecoder().decode(first.value.subarray(0, 16)) : "";
		const isPlaylist = ct.includes("mpegurl") || head.trimStart().startsWith("#EXTM3U");

		if (isPlaylist) {
			const chunks = first.value ? [first.value] : [];
			for (let c = await reader.read(); !c.done; c = await reader.read()) chunks.push(c.value);
			let text = new TextDecoder().decode(Buffer.concat(chunks));
			const hostToken = new URL(url).searchParams.get("token");
			const hq = req.query.headers ? `&headers=${encodeURIComponent(req.query.headers)}` : "";
			const wrap = (ref) => `/api/movies/proxy?url=${encodeURIComponent(childUrl(ref, r.url || url, hostToken))}${hq}`;
			text = text
				.replace(/^(?!#)(\S+)$/gm, (line) => wrap(line))
				.replace(/URI="([^"]+)"/g, (_m, ref) => `URI="${wrap(ref)}"`);
			res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
			return res.send(text);
		}

		res.status(r.status);
		for (const h of PASS_HEADERS) {
			const v = r.headers.get(h);
			if (v) res.setHeader(h, v);
		}
		if (!ct) res.setHeader("Content-Type", "application/octet-stream");
		if (first.done) return res.end();
		res.write(first.value);
		const rest = new ReadableStream({
			async pull(ctrl) {
				const c = await reader.read();
				c.done ? ctrl.close() : ctrl.enqueue(c.value);
			},
			cancel: () => reader.cancel(),
		});
		Readable.fromWeb(rest)
			.on("error", () => res.destroy())
			.pipe(res);
	} catch (e) {
		if (!res.headersSent) res.status(500).json({ error: e.message });
		else res.destroy();
	}
});

export function registerMovies(app) {
	app.use("/api/movies", router);
	console.log("movies: routes are on");
}
