import "./env.js";
import { createServer } from "node:http";
import { hostname } from "node:os";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import express from "express";
import compression from "compression";
import { server as wisp } from "@mercuryworkshop/wisp-js/server";
import { scramjetPath } from "@mercuryworkshop/scramjet/path";
import { controllerPath } from "@mercuryworkshop/scramjet-controller/path";
import { registerManga } from "./manga.js";
import { registerMovies } from "./movies/routes.js";
import { registerMusic } from "./music.js";
import { mountRelay } from "./relay/server.js";
import { registerLeaderboard } from "./leaderboard.js";

// Epoxy ships a single browser bundle; its folder is the folder of the entry file.
const epoxyPath = dirname(
	fileURLToPath(import.meta.resolve("@mercuryworkshop/epoxy-transport"))
);

const app = express();

// Gzip or brotli every text reply.
app.use(compression());

// AI relay on this server: /api/ai/health and /api/ai/chat.
// It reads OPENROUTER_API_KEY from the host environment. Mount it before the
// small JSON limit below, because chat messages with images are larger.
mountRelay(app, "/api/ai");

// JSON bodies for the manga library and the time leaderboard.
app.use(express.json({ limit: "64kb" }));

// Name-only sign in time leaderboard: /api/leaderboard.
registerLeaderboard(app);

// Our own files must never be stale. Vendor files change only on a deploy.
const freshPolicy = {
	setHeaders(res) {
		res.setHeader("Cache-Control", "no-cache");
	},
};
const cachePolicy = {
	setHeaders(res, file) {
		if (/\.html?$/.test(file)) res.setHeader("Cache-Control", "no-cache");
		else res.setHeader("Cache-Control", "public, max-age=604800");
	},
};

app.get("/healthz", (req, res) => res.type("text").send("ok"));

// Manga search, chapters, reader pages and the library.
registerManga(app);

// Movies and TV: TMDB details, stream lookup and the playback proxy.
registerMovies(app);
registerMusic(app);

// The Minecraft game page is 85 MB and lives at the repo root.
app.get("/26.3-fixed.html", (req, res) => {
	res.type("html");
	res.setHeader("Cache-Control", "public, max-age=3600");
	res.sendFile(fileURLToPath(new URL("./26.3-fixed.html", import.meta.url)), (err) => {
		if (err && !res.headersSent) res.status(404).send("The game file is not on this server.");
	});
});

// Proxy entry page: /go?url=https://example.com
app.get(["/go", "/go/"], (req, res) => {
	res.sendFile(fileURLToPath(new URL("./public/go.html", import.meta.url)));
});

// Our own files first, then the Scramjet, controller and epoxy files.
app.use(express.static("./public", freshPolicy));
app.use("/scramjet/", express.static(scramjetPath, cachePolicy));
app.use("/controller/", express.static(controllerPath, cachePolicy));
app.use("/epoxy/", express.static(epoxyPath, cachePolicy));

app.use((req, res) => {
	res.status(404);
	res.sendFile(fileURLToPath(new URL("./public/404.html", import.meta.url)));
});

const server = createServer();

server.on("request", (req, res) => {
	app(req, res);
});

server.on("upgrade", (req, socket, head) => {
	if (req.url.endsWith("/wisp/")) {
		wisp.routeRequest(req, socket, head);
		return;
	}
	socket.end();
});

const port = parseInt(process.env.PORT || "", 10) || 8080;
const host = process.env.HOST || "0.0.0.0";

server.on("listening", () => {
	console.log(`My Browser proxy listening on http://${host}:${port}`);
	console.log(`manga store: ${process.env.MONGODB_URI ? "MongoDB" : "data/manga.json"}`);
	console.log(`host: ${hostname()}`);
});

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

function shutdown() {
	console.log("Shutting down");
	server.close();
	process.exit(0);
}

server.listen({ port, host });
