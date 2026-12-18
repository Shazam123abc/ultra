import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* Time leaderboard: name-only sign in, total seconds on My Browser.
   Stored in data/leaderboard.json (the data folder is ignored by git). */
const FILE = fileURLToPath(new URL("./data/leaderboard.json", import.meta.url));
let board = {};
try {
	const raw = JSON.parse(fs.readFileSync(FILE, "utf8"));
	if (raw && typeof raw === "object" && !Array.isArray(raw)) board = raw;
} catch {}
let saveTimer = null;
function save() {
	clearTimeout(saveTimer);
	saveTimer = setTimeout(() => {
		try {
			fs.mkdirSync(path.dirname(FILE), { recursive: true });
			fs.writeFileSync(FILE, JSON.stringify(board));
		} catch {}
	}, 400);
}
function cleanName(v) {
	return String(v || "").replace(/[^\w .-]/g, "").trim().slice(0, 20);
}
function list() {
	return Object.values(board)
		.filter((e) => e && e.name && e.seconds > 0)
		.sort((a, b) => b.seconds - a.seconds)
		.map((e, i) => ({ rank: i + 1, name: e.name, seconds: e.seconds }));
}

export function registerLeaderboard(app) {
	app.get("/api/leaderboard", (req, res) => {
		const all = list();
		const want = cleanName(req.query && req.query.name).toLowerCase();
		const me = want ? all.find((e) => e.name.toLowerCase() === want) || null : null;
		res.json({ ok: true, list: all.slice(0, 50), total: all.length, me });
	});

	app.post("/api/leaderboard", (req, res) => {
		const name = cleanName(req.body && req.body.name);
		const seconds = Math.max(0, Math.min(120, Math.floor(Number(req.body && req.body.seconds) || 0)));
		if (name.length < 2 || seconds < 1) {
			return res.status(400).json({ ok: false, error: "A name (2-20 letters) and time are required." });
		}
		const key = name.toLowerCase();
		const entry = board[key] || (board[key] = { name, seconds: 0 });
		entry.name = name;
		entry.seconds += seconds;
		entry.updated = Date.now();
		save();
		const all = list();
		const rank = all.findIndex((e) => e.name.toLowerCase() === key) + 1;
		res.json({ ok: true, name: entry.name, seconds: entry.seconds, rank: rank || null });
	});
}
