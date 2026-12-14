import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* Manga section of My Browser.
   Search, chapters and pages come from the MangaDex API.
   The library is saved in MongoDB when MONGODB_URI is set,
   and in data/manga.json when it is not. */

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(ROOT, "data");
const DATA_FILE = path.join(DATA_DIR, "manga.json");

const MDX = "https://api.mangadex.org";
const UPLOADS = "https://uploads.mangadex.org";
const UA = "MyBrowserManga/1.0 (+https://fern.enzonic.dev)";
const TIMEOUT = 15000;

let mongo = null;
let mongoTried = false;

function send(res, code, body) {
	res.status(code).type("application/json").send(JSON.stringify(body));
}

async function mdx(endpoint, params = {}) {
	// MangaDex reads keys like "order[x]" and "includes[]" as they are,
	// so the keys stay plain and only the values are encoded.
	const query = Object.entries(params)
		.filter(([, value]) => value != null)
		.flatMap(([key, value]) =>
			(Array.isArray(value) ? value : [value]).map(
				(v) => key + "=" + encodeURIComponent(String(v))
			)
		)
		.join("&");
	const url = MDX + endpoint + (query ? "?" + query : "");
	const reply = await fetch(url, {
		headers: { accept: "application/json", "user-agent": UA },
		signal: AbortSignal.timeout(TIMEOUT),
	});
	if (!reply.ok) throw new Error("MangaDex answered " + reply.status);
	return reply.json();
}

/* ---------- small helpers ---------- */

function titleOf(manga) {
	const t = manga.attributes?.title || {};
	return t.en || t["ja-ro"] || t.ja || Object.values(t)[0] || "Untitled";
}

// The browser may block images from another site (ORB), so images go
// through this server instead.
function imgProxy(url) {
	if (!url) return "";
	return "/api/manga/img?url=" + encodeURIComponent(url);
}

function coverOf(manga, size = 256) {
	const rel = (manga.relationships || []).find((r) => r.type === "cover_art");
	const file = rel?.attributes?.fileName;
	if (!file) return "";
	return imgProxy(`${UPLOADS}/covers/${manga.id}/${file}.${size}.jpg`);
}

function authorOf(manga) {
	const rel = (manga.relationships || []).find((r) => r.type === "author");
	return rel?.attributes?.name || "";
}

function cardOf(manga) {
	const a = manga.attributes || {};
	const tags = (a.tags || [])
		.map((t) => t.attributes?.name?.en)
		.filter(Boolean)
		.slice(0, 4);
	return {
		id: manga.id,
		title: titleOf(manga),
		cover: coverOf(manga),
		coverLarge: coverOf(manga, 512),
		author: authorOf(manga),
		description: (a.description?.en || "").slice(0, 700),
		status: a.status || "unknown",
		year: a.year || null,
		lastChapter: a.lastChapter || "",
		rating: a.contentRating || "safe",
		tags,
		updatedAt: a.updatedAt || null,
	};
}

function chapterOf(c) {
	const a = c.attributes || {};
	return {
		id: c.id,
		number: a.chapter || "",
		volume: a.volume || "",
		title: a.title || "",
		pages: a.pages || 0,
		language: a.translatedLanguage || "en",
		publishedAt: a.publishAt || a.createdAt || null,
		group: (c.relationships || []).find((r) => r.type === "scanlation_group")?.attributes?.name || "",
		external: Boolean(a.externalUrl),
		externalUrl: a.externalUrl || "",
	};
}

/* ---------- library store ---------- */

async function connectMongo() {
	if (mongoTried) return mongo;
	mongoTried = true;
	const uri = process.env.MONGODB_URI;
	if (!uri) return null;
	try {
		const { MongoClient } = await import("mongodb");
		const client = new MongoClient(uri, { serverSelectionTimeoutMS: 6000 });
		await client.connect();
		const col = client.db(process.env.MONGODB_DB || "mybrowser").collection("manga_library");
		await col.createIndex({ user: 1, mangaId: 1 }, { unique: true });
		mongo = { client, col };
		console.log("manga: MongoDB is on");
	} catch (err) {
		console.warn("manga: MongoDB is off, using a file:", err.message);
		mongo = null;
	}
	return mongo;
}

async function readFileStore() {
	try {
		const raw = await fs.readFile(DATA_FILE, "utf8");
		const list = JSON.parse(raw);
		return Array.isArray(list) ? list : [];
	} catch {
		return [];
	}
}

async function writeFileStore(list) {
	await fs.mkdir(DATA_DIR, { recursive: true });
	await fs.writeFile(DATA_FILE, JSON.stringify(list, null, 2));
}

async function listLibrary(user) {
	const db = await connectMongo();
	if (db) return db.col.find({ user }).sort({ addedAt: -1 }).toArray();
	const all = await readFileStore();
	return all.filter((x) => x.user === user).sort((a, b) => String(b.addedAt).localeCompare(String(a.addedAt)));
}

async function addToLibrary(user, item) {
	const doc = {
		user,
		mangaId: String(item.mangaId || item.id || ""),
		title: String(item.title || "").slice(0, 300),
		cover: String(item.cover || "").slice(0, 500),
		author: String(item.author || "").slice(0, 200),
		status: String(item.status || "reading").slice(0, 30),
		addedAt: new Date().toISOString(),
	};
	if (!doc.mangaId) throw new Error("mangaId is missing");
	const db = await connectMongo();
	if (db) {
		await db.col.updateOne(
			{ user, mangaId: doc.mangaId },
			{ $set: doc },
			{ upsert: true }
		);
		return doc;
	}
	const all = await readFileStore();
	const i = all.findIndex((x) => x.user === user && x.mangaId === doc.mangaId);
	if (i >= 0) all[i] = { ...all[i], ...doc };
	else all.push(doc);
	await writeFileStore(all);
	return doc;
}

async function removeFromLibrary(user, mangaId) {
	const db = await connectMongo();
	if (db) {
		const out = await db.col.deleteOne({ user, mangaId });
		return out.deletedCount > 0;
	}
	const all = await readFileStore();
	const next = all.filter((x) => !(x.user === user && x.mangaId === mangaId));
	if (next.length === all.length) return false;
	await writeFileStore(next);
	return true;
}

function userOf(req) {
	return String(req.query.user || req.body?.user || "guest").slice(0, 60) || "guest";
}

/* ---------- routes ---------- */

const commonParams = {
	"includes[]": ["cover_art", "author"],
	"contentRating[]": ["safe", "suggestive"],
	"availableTranslatedLanguage[]": ["en"],
};

export function registerManga(app) {
	// Images: covers and chapter pages. Only MangaDex hosts are allowed.
	app.get("/api/manga/img", async (req, res) => {
		const raw = String(req.query.url || "");
		let target;
		try {
			target = new URL(raw);
		} catch {
			return send(res, 400, { error: "The image link is not valid." });
		}
		const host = target.hostname;
		const allowed =
			host === "uploads.mangadex.org" ||
			host.endsWith(".mangadex.org") ||
			host.endsWith(".mangadex.network");
		if (target.protocol !== "https:" || !allowed) {
			return send(res, 403, { error: "This image host is not allowed." });
		}
		try {
			const reply = await fetch(target, {
				headers: { "user-agent": UA, accept: "image/*" },
				signal: AbortSignal.timeout(TIMEOUT),
			});
			if (!reply.ok) return send(res, reply.status, { error: "The image server said " + reply.status });
			const type = reply.headers.get("content-type") || "image/jpeg";
			const bytes = Buffer.from(await reply.arrayBuffer());
			res.setHeader("Content-Type", type);
			res.setHeader("Cache-Control", "public, max-age=86400");
			res.setHeader("Access-Control-Allow-Origin", "*");
			res.send(bytes);
		} catch (err) {
			send(res, 502, { error: err.message });
		}
	});

	app.get("/api/manga/status", async (req, res) => {
		const db = await connectMongo();
		send(res, 200, {
			ok: true,
			store: db ? "mongodb" : "file",
			source: "MangaDex",
		});
	});

	app.get("/api/manga/search", async (req, res) => {
		const q = String(req.query.q || "").trim().slice(0, 120);
		const limit = Math.min(Number(req.query.limit) || 24, 40);
		const offset = Math.max(Number(req.query.offset) || 0, 0);
		const params = { ...commonParams, limit, offset, "order[relevance]": "desc" };
		if (q) params.title = q;
		if (req.query.sort === "popular") params["order[followedCount]"] = "desc";
		else params["order[relevance]"] = "desc";
		try {
			const data = await mdx("/manga", params);
			send(res, 200, { items: (data.data || []).map(cardOf), total: data.total || 0, offset });
		} catch (err) {
			send(res, 502, { error: err.message, items: [] });
		}
	});

	app.get("/api/manga/latest", async (req, res) => {
		const limit = Math.min(Number(req.query.limit) || 20, 40);
		const page = Math.max(Number(req.query.page) || 1, 1);
		try {
			const data = await mdx("/manga", {
				...commonParams,
				limit,
				offset: (page - 1) * limit,
				hasAvailableChapters: "true",
				"order[latestUploadedChapter]": "desc",
			});
			send(res, 200, { items: (data.data || []).map(cardOf), total: data.total || 0 });
		} catch (err) {
			send(res, 502, { error: err.message, items: [] });
		}
	});

	app.get("/api/manga/popular", async (req, res) => {
		const limit = Math.min(Number(req.query.limit) || 20, 40);
		try {
			const data = await mdx("/manga", {
				...commonParams,
				limit,
				hasAvailableChapters: "true",
				"order[followedCount]": "desc",
			});
			send(res, 200, { items: (data.data || []).map(cardOf), total: data.total || 0 });
		} catch (err) {
			send(res, 502, { error: err.message, items: [] });
		}
	});

	app.get("/api/manga/title/:id", async (req, res) => {
		try {
			const data = await mdx("/manga/" + encodeURIComponent(req.params.id), {
				"includes[]": ["cover_art", "author", "artist"],
			});
			const card = cardOf(data.data);
			card.artist = (data.data.relationships || []).find((r) => r.type === "artist")?.attributes?.name || "";
			send(res, 200, card);
		} catch (err) {
			send(res, 502, { error: err.message });
		}
	});

	app.get("/api/manga/title/:id/chapters", async (req, res) => {
		const lang = String(req.query.lang || "en").slice(0, 8);
		try {
			const data = await mdx("/manga/" + encodeURIComponent(req.params.id) + "/feed", {
				limit: 500,
				"translatedLanguage[]": [lang],
				"includes[]": ["scanlation_group"],
				"order[chapter]": "asc",
				"order[volume]": "asc",
				includeFutureUpdates: "0",
			});
			// One entry per chapter number keeps the list short and clean.
			const seen = new Set();
			const chapters = (data.data || [])
				.map(chapterOf)
				.filter((c) => c.pages > 0)
				.filter((c) => !c.external)
				.filter((c) => {
					const key = c.number || c.id;
					if (seen.has(key)) return false;
					seen.add(key);
					return true;
				});
			send(res, 200, { chapters });
		} catch (err) {
			send(res, 502, { error: err.message, chapters: [] });
		}
	});

	app.get("/api/manga/chapter/:id/pages", async (req, res) => {
		try {
			const data = await mdx("/at-home/server/" + encodeURIComponent(req.params.id));
			const base = data.baseUrl;
			const hash = data.chapter?.hash;
			const files = data.chapter?.data?.length ? data.chapter.data : data.chapter?.dataSaver || [];
			const folder = data.chapter?.data?.length ? "data" : "data-saver";
			const pages = files.map((f) => imgProxy(`${base}/${folder}/${hash}/${f}`));
			send(res, 200, { pages, total: pages.length });
		} catch (err) {
			send(res, 502, { error: err.message, pages: [] });
		}
	});

	app.get("/api/manga/library", async (req, res) => {
		const user = userOf(req);
		try {
			send(res, 200, { user, items: await listLibrary(user) });
		} catch (err) {
			send(res, 500, { error: err.message, items: [] });
		}
	});

	app.post("/api/manga/library", async (req, res) => {
		const user = userOf(req);
		try {
			const doc = await addToLibrary(user, req.body || {});
			send(res, 200, { ok: true, item: doc });
		} catch (err) {
			send(res, 400, { error: err.message });
		}
	});

	app.delete("/api/manga/library/:id", async (req, res) => {
		const user = userOf(req);
		try {
			const done = await removeFromLibrary(user, req.params.id);
			send(res, done ? 200 : 404, { ok: done });
		} catch (err) {
			send(res, 500, { error: err.message });
		}
	});

	console.log("manga: routes are on");
}
