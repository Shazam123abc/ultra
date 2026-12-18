import express from "express";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

/* Small AI relay for the My Browser AI page.
   The key stays on the host, in the environment (OPENROUTER_API_KEY).
   It can run on its own (node relay/server.js) or inside the main server
   at /api/ai (see server.js). */

const MAX_BODY = "20mb";

export function createRelayRouter() {
	const MODEL = process.env.MODEL || "meta/muse-ember-1.1:free";
	const API_URL = process.env.OPENROUTER_URL || "https://openrouter.ai/api/v1/chat/completions";
	const ALLOWED_ORIGIN = (process.env.ALLOWED_ORIGIN || "*").trim() || "*";
	const KEY = () => String(process.env.OPENROUTER_API_KEY || "").trim();
	const LIMIT = Number(process.env.RATE_LIMIT) || 20; // requests per minute per IP
	const WINDOW_MS = 60_000;

	const router = express.Router();
	router.use(express.json({ limit: MAX_BODY }));

	/* CORS: one origin when ALLOWED_ORIGIN is set, else any origin. */
	router.use((req, res, next) => {
		res.setHeader("Access-Control-Allow-Origin", ALLOWED_ORIGIN);
		res.setHeader("Vary", "Origin");
		res.setHeader("Access-Control-Allow-Headers", "Content-Type, x-user-key");
		res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
		if (req.method === "OPTIONS") return res.sendStatus(204);
		next();
	});

	/* Simple per-IP rate limit: LIMIT requests in a rolling minute. */
	const hits = new Map();

	function clientIp(req) {
		return String(req.ip || req.socket?.remoteAddress || "unknown").replace(/^::ffff:/, "");
	}

	function limited(ip) {
		const now = Date.now();
		const list = (hits.get(ip) || []).filter((t) => now - t < WINDOW_MS);
		if (list.length >= LIMIT) {
			hits.set(ip, list);
			return true;
		}
		list.push(now);
		hits.set(ip, list);
		if (hits.size > 5000) {
			for (const [k, v] of hits) if (!v.some((t) => now - t < WINDOW_MS)) hits.delete(k);
		}
		return false;
	}

	router.get("/health", (_req, res) => {
		res.setHeader("Cache-Control", "no-store");
		res.json({ ok: true, model: MODEL, key: Boolean(KEY()) });
	});

	router.post("/chat", async (req, res) => {
		const ip = clientIp(req);
		if (limited(ip)) {
			return res.status(429).json({ error: "Too many requests. Wait a minute and try again." });
		}
		// A visitor can bring their own OpenRouter key from Settings (x-user-key).
		// It is used only for this request and is never saved by the relay.
		const userKey = String(req.headers["x-user-key"] || "").trim().slice(0, 300);
		const key = userKey || KEY();
		if (!key) {
			return res.status(503).json({ error: "AI is waking up, try again in a few seconds. You can also add your own API key in Settings." });
		}
		const body = req.body || {};
		const messages = Array.isArray(body.messages) ? body.messages : null;
		if (!messages || !messages.length) {
			return res.status(400).json({ error: "messages is required" });
		}
		const stream = body.stream === true;

		const payload = { model: MODEL, messages, stream };
		if (Number.isFinite(Number(body.max_tokens)) && Number(body.max_tokens) > 0) {
			payload.max_tokens = Math.min(Number(body.max_tokens), 8192);
		}

		const headers = {
			Authorization: `Bearer ${key}`,
			"Content-Type": "application/json",
			"HTTP-Referer": process.env.SITE_URL || "https://fern.enzonic.dev",
			"X-Title": "My Browser AI",
		};

		const ctrl = new AbortController();
		const timer = setTimeout(() => ctrl.abort(), 120_000);
		// Stop the upstream call only when the browser goes away before we finish.
		res.on("close", () => {
			if (!res.writableEnded) ctrl.abort();
		});

		let upstream;
		try {
			upstream = await fetch(API_URL, {
				method: "POST",
				headers,
				body: JSON.stringify(payload),
				signal: ctrl.signal,
			});
		} catch (err) {
			clearTimeout(timer);
			if (req.destroyed) return;
			return res.status(502).json({ ok: false, error: "Relay could not reach the model." });
		}
		clearTimeout(timer);

		if (!upstream.ok) {
			let detail = "";
			try {
				const data = await upstream.json();
				detail = data?.error?.message || data?.message || "";
			} catch {}
			if (upstream.status === 401 || upstream.status === 403) {
				return res.status(401).json({ ok: false, error: "The AI key was rejected. Check the key in Settings." });
			}
			const status = upstream.status === 429 ? 429 : upstream.status === 400 ? 400 : 502;
			const friendly =
				status === 429
					? "The AI is busy right now. Try again in a moment."
					: status === 400
						? detail || "Bad request."
						: "The AI did not answer. Try again in a moment.";
			return res.status(status).json({ ok: false, error: friendly, detail: detail.slice(0, 300) });
		}

		if (!stream || !upstream.body) {
			const text = await upstream.text();
			res.setHeader("Content-Type", upstream.headers.get("content-type") || "application/json");
			return res.status(upstream.status).send(text);
		}

		res.status(200);
		res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
		res.setHeader("Cache-Control", "no-cache, no-transform");
		res.setHeader("X-Accel-Buffering", "no");
		res.setHeader("Connection", "keep-alive");
		res.flushHeaders?.();

		const pipe = Readable.fromWeb(upstream.body);
		pipe.on("error", () => res.end());
		res.on("close", () => {
			if (!res.writableEnded) pipe.destroy();
		});
		pipe.pipe(res);
	});

	router.use((_req, res) => res.status(404).json({ ok: false, error: "Not found" }));

	return router;
}

/* Put the relay on an existing Express app, for example at "/api/ai". */
export function mountRelay(app, prefix) {
	app.set("trust proxy", 1);
	app.use(prefix, createRelayRouter());
}

/* Run on its own: node relay/server.js */
const self = fileURLToPath(import.meta.url);
const entry = process.argv[1] ? resolve(process.argv[1]) : "";
if (entry && entry.toLowerCase() === self.toLowerCase()) {
	const PORT = Number(process.env.PORT) || 8787;
	const app = express();
	app.disable("x-powered-by");
	app.use(createRelayRouter());
	app.listen(PORT, "0.0.0.0", () => {
		console.log(
			`relay on :${PORT} · model ${process.env.MODEL || "meta/muse-ember-1.1:free"} · key ${
				String(process.env.OPENROUTER_API_KEY || "").trim() ? "set" : "NOT SET"
			} · origin ${(process.env.ALLOWED_ORIGIN || "*").trim() || "*"}`
		);
	});
}
