import express from "express";

/* Music backend, ported from x8rr/music (Tidal search and metadata).
   The audio comes from YouTube, found by name, so no yt-dlp is needed. */

const CLIENT_ID = process.env.TIDAL_CLIENT_ID || "txNoH4kkV41MfH25";
const CLIENT_SECRET =
	process.env.TIDAL_CLIENT_SECRET ||
	"dQjy0MinCEvxi1O4UmxvxWnDjt4cgHBPw8ll6nYBk98=";
const COUNTRY = process.env.TIDAL_COUNTRY || "US";
const TIMEOUT_MS = Number(process.env.TIDAL_TIMEOUT_MS) || 8000;
const UA =
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

let token = { value: "", exp: 0 };
let tokenJob = null;

async function getToken() {
	if (token.value && Date.now() < token.exp) return token.value;
	tokenJob ??= fetchToken().finally(() => (tokenJob = null));
	return tokenJob;
}

async function fetchToken() {
	const res = await fetch("https://auth.tidal.com/v1/oauth2/token", {
		signal: AbortSignal.timeout(TIMEOUT_MS),
		method: "POST",
		headers: {
			"Content-Type": "application/x-www-form-urlencoded",
			Authorization:
				"Basic " + Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64"),
		},
		body: new URLSearchParams({
			client_id: CLIENT_ID,
			client_secret: CLIENT_SECRET,
			grant_type: "client_credentials",
		}),
	});
	if (!res.ok) throw new Error(`Tidal token failed: ${res.status}`);
	const data = await res.json();
	token = {
		value: data.access_token,
		exp: Date.now() + (data.expires_in ?? 3600) * 1000 - 60_000,
	};
	return token.value;
}

async function tidal(path, params = {}) {
	const auth = await getToken();
	const url = new URL(`https://api.tidal.com${path}`);
	url.searchParams.set("countryCode", COUNTRY);
	for (const [k, v] of Object.entries(params)) {
		if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
	}
	const res = await fetch(url, {
		headers: { Authorization: `Bearer ${auth}` },
		signal: AbortSignal.timeout(TIMEOUT_MS),
	});
	if (!res.ok) throw new Error(`Tidal ${path} -> ${res.status}`);
	return res.json();
}

/* ---------- small cache ---------- */

const cache = new Map();
const CACHE_MS = 10 * 60_000;

function cached(key, fn) {
	const hit = cache.get(key);
	if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
	const value = fn().catch((err) => {
		cache.delete(key);
		throw err;
	});
	cache.set(key, { at: Date.now(), value });
	if (cache.size > 300) {
		const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
		if (oldest) cache.delete(oldest[0]);
	}
	return value;
}

/* ---------- shapes ---------- */

function image(uuid, size = 320) {
	if (!uuid) return "";
	return `https://resources.tidal.com/images/${String(uuid).replace(/-/g, "/")}/${size}x${size}.jpg`;
}

function track(t) {
	if (!t) return null;
	const artists = (t.artists || []).map((a) => a.name).filter(Boolean);
	return {
		id: t.id,
		title: t.title || "",
		artist: artists.join(", ") || t.artist?.name || "",
		artistId: t.artist?.id || t.artists?.[0]?.id || null,
		album: t.album?.title || "",
		albumId: t.album?.id || null,
		cover: image(t.album?.cover),
		duration: t.duration || 0,
		explicit: !!t.explicit,
	};
}

function album(a) {
	if (!a) return null;
	return {
		id: a.id,
		title: a.title || "",
		artist: a.artist?.name || (a.artists || []).map((x) => x.name).join(", "),
		artistId: a.artist?.id || a.artists?.[0]?.id || null,
		cover: image(a.cover),
		year: (a.releaseDate || "").slice(0, 4),
		tracks: a.numberOfTracks || 0,
	};
}

function artist(a) {
	if (!a) return null;
	return {
		id: a.id,
		name: a.name || "",
		cover: image(a.picture),
	};
}

/* ---------- mixes ---------- */

const MIXES = [
	{ id: "daily1", name: "Daily Mix 1", desc: "Pop, dance and big hooks", q: "pop hits" },
	{ id: "daily2", name: "Daily Mix 2", desc: "Hip hop and rap", q: "hip hop hits" },
	{ id: "daily3", name: "Daily Mix 3", desc: "Indie and alt", q: "indie alternative" },
	{ id: "daily4", name: "Daily Mix 4", desc: "Rock and metal", q: "rock classics" },
	{ id: "chill", name: "Chill Mix", desc: "Slow down a little", q: "chill acoustic" },
	{ id: "lofi", name: "Lofi Beats", desc: "Beats to think to", q: "lofi beats" },
	{ id: "workout", name: "Workout", desc: "Move faster", q: "workout energy" },
	{ id: "night", name: "Night Drives", desc: "For the long way home", q: "night drive synth" },
];

function mixById(id) {
	return MIXES.find((m) => m.id === id) || null;
}

async function mixTracks(mix) {
	const data = await tidal("/v1/search/tracks", { query: mix.q, limit: 25 });
	return (data.items || []).map(track).filter(Boolean);
}

/* ---------- 30-second preview (Deezer, no key needed) ---------- */

/* Deezer cuts previews from 0:30 to 1:00 of the song. Shorter songs use the
   last 30 seconds, and clips of 30 seconds or less use the whole song.
   The lyrics timings need this offset to stay in sync with the preview. */
function previewStart(duration) {
	if (!duration || duration <= 30) return 0;
	if (duration <= 60) return Math.max(0, duration - 30);
	return 30;
}

async function preview(query) {
	const res = await fetch(
		"https://api.deezer.com/search?q=" + encodeURIComponent(query) + "&limit=1",
		{ signal: AbortSignal.timeout(8000) },
	);
	if (!res.ok) throw new Error(`Deezer search failed: ${res.status}`);
	const data = await res.json();
	const hit = (data.data || [])[0];
	if (!hit || !hit.preview) return null;
	const dur = hit.duration || 30;
	return {
		url: hit.preview,
		duration: dur,
		start: previewStart(dur),
		match: {
			title: hit.title || hit.title_short || "",
			artist: hit.artist?.name || "",
			album: hit.album?.title || "",
		},
	};
}

/* ---------- lyrics (LRCLIB, no key needed) ---------- */

const LRCLIB_UA = "My Browser Music/1.0 (https://fern.enzonic.dev)";

async function lrclib(path, params) {
	const url = new URL("https://lrclib.net/api/" + path);
	for (const [k, v] of Object.entries(params)) {
		if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
	}
	const res = await fetch(url, {
		headers: { "User-Agent": LRCLIB_UA, Accept: "application/json" },
		signal: AbortSignal.timeout(8000),
	});
	if (!res.ok) return null;
	return res.json();
}

function pickLyrics(list, seconds) {
	if (!Array.isArray(list) || !list.length) return null;
	const synced = list.filter((r) => r && r.syncedLyrics);
	const plain = list.filter((r) => r && r.plainLyrics);
	const pool = synced.length ? synced : plain;
	if (!pool.length) return list.find((r) => r && r.instrumental) || null;
	if (!seconds) return pool[0];
	return pool
		.slice()
		.sort(
			(a, b) => Math.abs((a.duration || 0) - seconds) - Math.abs((b.duration || 0) - seconds),
		)[0];
}

async function findLyrics({ title, artist, album, duration }) {
	const seconds = duration > 0 ? Math.round(duration / 1000) : undefined;
	let rec = null;
	if (title && artist) {
		rec = await lrclib("get", {
			track_name: title,
			artist_name: artist,
			album_name: album || undefined,
			duration: seconds,
		}).catch(() => null);
	}
	if (!rec) {
		let list = await lrclib("search", { track_name: title, artist_name: artist }).catch(
			() => null,
		);
		let picked = pickLyrics(list, seconds);
		if (!picked) {
			list = await lrclib("search", { q: `${title} ${artist || ""}`.trim() }).catch(() => null);
			picked = pickLyrics(list, seconds);
		}
		rec = picked;
	}
	if (!rec) return null;
	return {
		synced: rec.syncedLyrics || null,
		plain: rec.plainLyrics || null,
		instrumental: !!rec.instrumental,
		title: rec.trackName || rec.name || title,
		artist: rec.artistName || artist,
	};
}

/* ---------- routes ---------- */

export function registerMusic(app) {
	const api = express.Router();

	const wrap = (fn) => (req, res) => {
		fn(req, res).catch((err) => {
			console.error("[music]", req.path, err.message);
			res.status(502).json({ error: err.message || "Music source failed" });
		});
	};

	api.get("/status", (_req, res) => res.json({ ok: true, country: COUNTRY }));

	api.get(
		"/search",
		wrap(async (req, res) => {
			const q = String(req.query.q || "").trim();
			if (!q) return res.json({ tracks: [], albums: [], artists: [] });
			const limit = Math.min(Number(req.query.limit) || 20, 40);
			const [tracks, albums, artists] = await Promise.all([
				tidal("/v1/search/tracks", { query: q, limit }).catch(() => ({ items: [] })),
				tidal("/v1/search/albums", { query: q, limit: 12 }).catch(() => ({ items: [] })),
				tidal("/v1/search/artists", { query: q, limit: 8 }).catch(() => ({ items: [] })),
			]);
			res.json({
				tracks: (tracks.items || []).map(track).filter(Boolean),
				albums: (albums.items || []).map(album).filter(Boolean),
				artists: (artists.items || []).map(artist).filter(Boolean),
			});
		}),
	);

	api.get(
		"/browse",
		wrap(async (_req, res) => {
			const data = await cached("browse", async () => {
				const [trending, fresh] = await Promise.all([
					tidal("/v1/search/tracks", { query: "top hits", limit: 20 }).catch(() => ({ items: [] })),
					tidal("/v1/search/albums", { query: "new music", limit: 12 }).catch(() => ({ items: [] })),
				]);
				return {
					mixes: MIXES.map(({ id, name, desc }) => ({ id, name, desc })),
					trending: (trending.items || []).map(track).filter(Boolean),
					albums: (fresh.items || []).map(album).filter(Boolean),
				};
			});
			res.json(data);
		}),
	);

	api.get(
		"/mix/:id",
		wrap(async (req, res) => {
			const mix = mixById(req.params.id);
			if (!mix) return res.status(404).json({ error: "No such mix" });
			const tracks = await cached(`mix:${mix.id}`, () => mixTracks(mix));
			res.json({ id: mix.id, name: mix.name, desc: mix.desc, tracks });
		}),
	);

	api.get(
		"/album/:id",
		wrap(async (req, res) => {
			const id = String(req.params.id).replace(/\D/g, "");
			if (!id) return res.status(400).json({ error: "Bad album id" });
			const data = await cached(`album:${id}`, async () => {
				const [info, items] = await Promise.all([
					tidal(`/v1/albums/${id}`),
					tidal(`/v1/albums/${id}/items`, { limit: 100 }),
				]);
				return {
					album: album(info),
					tracks: (items.items || [])
						.map((row) => track({ ...row.item, album: row.item?.album || info }))
						.filter(Boolean),
				};
			});
			res.json(data);
		}),
	);

	api.get(
		"/artist/:id",
		wrap(async (req, res) => {
			const id = String(req.params.id).replace(/\D/g, "");
			if (!id) return res.status(400).json({ error: "Bad artist id" });
			const data = await cached(`artist:${id}`, async () => {
				const [info, top, albums] = await Promise.all([
					tidal(`/v1/artists/${id}`),
					tidal(`/v1/artists/${id}/toptracks`, { limit: 15 }).catch(() => ({ items: [] })),
					tidal(`/v1/artists/${id}/albums`, { limit: 12 }).catch(() => ({ items: [] })),
				]);
				return {
					artist: artist(info),
					tracks: (top.items || []).map(track).filter(Boolean),
					albums: (albums.items || []).map(album).filter(Boolean),
				};
			});
			res.json(data);
		}),
	);

	api.get(
		"/preview",
		wrap(async (req, res) => {
			const q = String(req.query.q || "").trim();
			if (!q) return res.status(400).json({ error: "Missing q" });
			const data = await cached("prev:" + q.toLowerCase(), () => preview(q));
			if (!data) return res.status(404).json({ error: "No preview for this song" });
			res.json(data);
		}),
	);

	api.get(
		"/lyrics",
		wrap(async (req, res) => {
			const title = String(req.query.title || "").trim().slice(0, 160);
			const artist = String(req.query.artist || "").trim().slice(0, 160);
			const album = String(req.query.album || "").trim().slice(0, 160);
			const duration = Math.max(0, Number(req.query.duration) || 0);
			if (!title) return res.status(400).json({ error: "Missing title" });
			const key = ["lrc", title, artist, album, Math.round(duration / 1000)].join("|").toLowerCase();
			const data = await cached(key, () => findLyrics({ title, artist, album, duration }));
			if (!data) return res.status(404).json({ error: "No lyrics found" });
			res.json(data);
		}),
	);

	api.get(
		"/art",
		wrap(async (req, res) => {
			const raw = String(req.query.u || "");
			let url;
			try {
				url = new URL(raw);
			} catch {
				return res.status(400).end();
			}
			if (!/(^|\.)tidal\.com$/.test(url.hostname)) return res.status(403).end();
			const upstream = await fetch(url, {
				headers: { "User-Agent": UA },
				signal: AbortSignal.timeout(12_000),
			});
			if (!upstream.ok) return res.status(upstream.status).end();
			res.set("Content-Type", upstream.headers.get("content-type") || "image/jpeg");
			res.set("Cache-Control", "public, max-age=604800");
			res.send(Buffer.from(await upstream.arrayBuffer()));
		}),
	);

	app.use("/api/music", api);
	console.log("music: routes are on");
}
