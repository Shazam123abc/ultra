import express from "express";
import { Readable } from "node:stream";

/* AI routes. Text and images come from Pollinations (gen.pollinations.ai).
   The API key stays on this server: the page only talks to /api/ai. */

const BASE = process.env.POLLINATIONS_BASE || "https://gen.pollinations.ai";
const DEFAULT_MODEL = process.env.POLLINATIONS_MODEL || "openai/gpt-5.4-nano";
const DEFAULT_IMAGE_MODEL = process.env.POLLINATIONS_IMAGE_MODEL || "flux";
/* The site key for visitors. It is stored garbled so it is not easy to read
   in the public repo. Set POLLINATIONS_API_KEY on the host to use your own
   key instead; the host value always wins and stays fully private. */
const STORED = "KTEFYm0AHy07ahsJKTUVagkcHBUNFC8dEBY5MDBtMmg3DjU=";
const MASK = 0x5a;

function storedKey() {
	try {
		const raw = Buffer.from(STORED, "base64");
		return Buffer.from([...raw].map((b) => b ^ MASK)).toString("utf8");
	} catch {
		return "";
	}
}

const KEY = () => String(process.env.POLLINATIONS_API_KEY || storedKey()).trim();

function upstreamHeaders(extra = {}) {
	const headers = { ...extra };
	const key = KEY();
	if (key) headers.Authorization = `Bearer ${key}`;
	return headers;
}

async function upstreamError(res, reply) {
	let detail = "";
	try {
		const data = await reply.clone().json();
		detail = data?.error?.message || data?.message || "";
	} catch {
		detail = "";
	}
	const status = reply.status === 401 || reply.status === 403 ? 401 : 502;
	res.status(status).json({
		error:
			status === 401
				? "The AI needs a Pollinations API key. Ask the owner to add POLLINATIONS_API_KEY."
				: detail || `Pollinations answered ${reply.status}.`,
	});
}

export function registerAI(app) {
	const api = express.Router();

	api.get("/status", (_req, res) => {
		res.json({ key: Boolean(KEY()), model: DEFAULT_MODEL, imageModel: DEFAULT_IMAGE_MODEL });
	});

	let modelsCache = { at: 0, list: [] };
	api.get("/models", async (_req, res) => {
		if (Date.now() - modelsCache.at < 60 * 60_000 && modelsCache.list.length) {
			return res.json({ models: modelsCache.list });
		}
		try {
			const reply = await fetch(`${BASE}/models`, {
				headers: upstreamHeaders(),
				signal: AbortSignal.timeout(15_000),
			});
			if (!reply.ok) return upstreamError(res, reply);
			const all = await reply.json();
			const list = (Array.isArray(all) ? all : [])
				.filter((m) => (m.category || "text") === "text" && m.name)
				.map((m) => ({
					id: m.name,
					title: m.title || m.name,
					publisher: m.publisher || "",
				}))
				.slice(0, 60);
			modelsCache = { at: Date.now(), list };
			res.json({ models: list });
		} catch (err) {
			res.status(502).json({ error: err.message || "Could not load models" });
		}
	});

	api.post("/chat", async (req, res) => {
		const body = req.body || {};
		const messages = Array.isArray(body.messages) ? body.messages : null;
		if (!messages || !messages.length) {
			return res.status(400).json({ error: "messages is required" });
		}
		const clean = messages
			.slice(-30)
			.filter((m) => m && (m.role === "user" || m.role === "assistant"))
			.map((m) => ({ role: m.role, content: String(m.content ?? "").slice(0, 8000) }));
		const payload = {
			model: String(body.model || DEFAULT_MODEL).slice(0, 80),
			messages: clean,
			stream: true,
		};
		if (typeof body.system === "string" && body.system.trim()) {
			payload.messages = [{ role: "system", content: body.system.slice(0, 2000) }, ...clean];
		}

		let reply;
		try {
			reply = await fetch(`${BASE}/v1/chat/completions`, {
				method: "POST",
				headers: upstreamHeaders({ "Content-Type": "application/json" }),
				body: JSON.stringify(payload),
				signal: AbortSignal.timeout(120_000),
			});
		} catch (err) {
			return res.status(502).json({ error: err.message || "The AI did not answer." });
		}
		if (!reply.ok || !reply.body) return upstreamError(res, reply);

		res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
		res.setHeader("Cache-Control", "no-cache, no-transform");
		res.setHeader("X-Accel-Buffering", "no");
		res.flushHeaders?.();

		const stream = Readable.fromWeb(reply.body);
		stream.on("error", () => res.end());
		req.on("close", () => stream.destroy());
		stream.pipe(res);
	});

	api.get("/image", async (req, res) => {
		const prompt = String(req.query.prompt || "").trim().slice(0, 600);
		if (!prompt) return res.status(400).json({ error: "prompt is required" });
		const width = Math.min(Math.max(Number(req.query.width) || 1024, 256), 1536);
		const height = Math.min(Math.max(Number(req.query.height) || 1024, 256), 1536);
		const model = String(req.query.model || DEFAULT_IMAGE_MODEL).slice(0, 60);
		const seed = Number(req.query.seed) || Math.floor(Math.random() * 1e9);

		const url = new URL(`${BASE}/image/${encodeURIComponent(prompt)}`);
		url.searchParams.set("model", model);
		url.searchParams.set("width", String(width));
		url.searchParams.set("height", String(height));
		url.searchParams.set("seed", String(seed));

		let reply;
		try {
			reply = await fetch(url, {
				headers: upstreamHeaders(),
				signal: AbortSignal.timeout(90_000),
			});
		} catch (err) {
			return res.status(502).json({ error: err.message || "The image did not load." });
		}
		if (!reply.ok) return upstreamError(res, reply);
		const type = reply.headers.get("content-type") || "image/jpeg";
		if (!type.startsWith("image/")) return res.status(502).json({ error: "No image came back." });
		res.setHeader("Content-Type", type);
		res.setHeader("Cache-Control", "public, max-age=3600");
		Readable.fromWeb(reply.body).pipe(res);
	});

	app.use("/api/ai", api);
	console.log(`ai: routes are on (key ${KEY() ? "set" : "not set"})`);
}
