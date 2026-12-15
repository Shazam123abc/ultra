/* My Browser movies app.
   Views live in the URL hash: #/ , #/search?q= , #/list , #/title/<type>/<id>.
   Data comes from /api/movies (TMDB details and stream lookup).
   "My list" and "Continue watching" are saved in localStorage. */

const API = "/api/movies";
const box = document.getElementById("content");
const qInput = document.getElementById("q");
const toastEl = document.getElementById("toast");
const playerEl = document.getElementById("player");
const video = document.getElementById("video");
const pTitle = document.getElementById("pTitle");
const pStatus = document.getElementById("pStatus");
const pServers = document.getElementById("pServers");
const pMsg = document.getElementById("pMsg");

const LIST_KEY = "mv.list";
const CONT_KEY = "mv.continue";
const MAX_CONT = 12;

let tmdbReady = null; // null = not checked yet

/* ---------- small helpers ---------- */

let toastTimer = 0;
function toast(text) {
	toastEl.textContent = text;
	toastEl.hidden = false;
	clearTimeout(toastTimer);
	toastTimer = setTimeout(() => (toastEl.hidden = true), 2600);
}

function esc(text) {
	return String(text == null ? "" : text)
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

async function api(path) {
	const reply = await fetch(API + path, { headers: { accept: "application/json" } });
	let data = {};
	try {
		data = await reply.json();
	} catch {
		data = {};
	}
	if (!reply.ok) throw new Error(data.error || "The server said " + reply.status);
	return data;
}

function img(path, size = "w500") {
	if (!path) return "";
	return `${API}/img?p=${encodeURIComponent(path)}&s=${size}`;
}

function yearOf(item) {
	const d = item.release_date || item.first_air_date || "";
	return d ? String(d).slice(0, 4) : "";
}

function typeOf(item) {
	if (item.media_type === "tv" || item.media_type === "movie") return item.media_type;
	return item.name && !item.title ? "tv" : "movie";
}

function titleOf(item) {
	return item.title || item.name || "Untitled";
}

function count(n) {
	n = Number(n) || 0;
	if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "m";
	if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "k";
	return String(n);
}

function runtimeText(mins) {
	mins = Number(mins) || 0;
	if (!mins) return "";
	const h = Math.floor(mins / 60);
	const m = mins % 60;
	return h ? `${h}h ${m ? m + "m" : ""}`.trim() : `${m}m`;
}

function clockText(sec) {
	sec = Math.max(0, Math.floor(Number(sec) || 0));
	const h = Math.floor(sec / 3600);
	const m = Math.floor((sec % 3600) / 60);
	const s = sec % 60;
	const pad = (x) => String(x).padStart(2, "0");
	return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function readLS(key, fallback) {
	try {
		const v = JSON.parse(localStorage.getItem(key) || "null");
		return v && typeof v === "object" ? v : fallback;
	} catch {
		return fallback;
	}
}
function writeLS(key, value) {
	try {
		localStorage.setItem(key, JSON.stringify(value));
	} catch {}
}

const ICON = {
	star: '<svg viewBox="0 0 24 24"><path d="M12 4l2.5 5.2 5.5.8-4 3.9 1 5.6L12 16.8 7 19.5l1-5.6-4-3.9 5.5-.8z"/></svg>',
	eye: '<svg viewBox="0 0 24 24"><path d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.5"/></svg>',
	heart: '<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-9.4A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.6c0 5-7 9.4-7 9.4z"/></svg>',
};

function cardHTML(item) {
	const type = typeOf(item);
	const title = titleOf(item);
	const year = yearOf(item);
	const vote = Number(item.vote_average) > 0 ? Number(item.vote_average).toFixed(1) : "0.0";
	const poster = item.poster_path
		? `<img src="${esc(img(item.poster_path, "w500"))}" alt="${esc(title)} poster" loading="lazy">`
		: `<span class="none">${esc(title)}</span>`;
	return `<article class="card" data-type="${type}" data-id="${esc(item.id)}" role="button" tabindex="0" aria-label="${esc(title)}">
		<div class="poster">
			${poster}
			<span class="badge"><i>★</i>${vote}</span>
			<span class="badge type">${type === "tv" ? "TV" : "Movie"}</span>
			<div class="poster-foot">
				<span>${ICON.heart}${count(item.popularity)}</span>
				<span>${ICON.eye}${count(item.vote_count)}</span>
			</div>
		</div>
		<div class="card-title"><i class="dot"></i><span>${esc(title)}</span></div>
		<div class="card-meta"><b>${type === "tv" ? "TV" : "Movie"}</b>${year ? `<span>·</span><span>${esc(year)}</span>` : ""}</div>
	</article>`;
}

function gridHTML(items) {
	if (!items || !items.length) return `<div class="empty">Nothing here yet.</div>`;
	return `<div class="grid">${items.map(cardHTML).join("")}</div>`;
}

function loadingGrid(n = 12) {
	return `<div class="sk-grid">${'<div class="sk"></div>'.repeat(n)}</div>`;
}

function setupHTML() {
	return `<div class="msg"><b>The movies app needs a TMDB key</b>
		Add <code>TMDB_API_KEY</code> to the server settings, then reload this page.<br>
		A free key comes from themoviedb.org (Settings, then API).</div>`;
}

/* ---------- my list and continue watching ---------- */

function savedList() {
	const v = readLS(LIST_KEY, []);
	return Array.isArray(v) ? v : [];
}
function inList(type, id) {
	return savedList().some((x) => x.type === type && String(x.id) === String(id));
}
function toggleList(item) {
	const type = typeOf(item);
	const id = String(item.id);
	let list = savedList();
	if (inList(type, id)) {
		list = list.filter((x) => !(x.type === type && String(x.id) === id));
		toast("Removed from your list");
	} else {
		list.unshift({
			type,
			id,
			title: titleOf(item),
			poster: item.poster_path || "",
			year: yearOf(item),
			vote: Number(item.vote_average) || 0,
		});
		toast("Added to your list");
	}
	writeLS(LIST_KEY, list);
}

function continueList() {
	const v = readLS(CONT_KEY, []);
	return Array.isArray(v) ? v : [];
}
function saveProgress(item, pos, dur) {
	if (!item || !dur || !Number.isFinite(pos) || pos < 5) return;
	const key = `${item.type}:${item.id}:${item.season || 0}:${item.episode || 0}`;
	const list = continueList().filter((x) => x.key !== key);
	list.unshift({
		key,
		type: item.type,
		id: item.id,
		title: item.title,
		poster: item.poster || "",
		backdrop: item.backdrop || "",
		season: item.season || 0,
		episode: item.episode || 0,
		pos: Math.floor(pos),
		dur: Math.floor(dur),
		at: Date.now(),
	});
	writeLS(CONT_KEY, list.slice(0, MAX_CONT));
}

/* ---------- views ---------- */

async function checkTmdb() {
	if (tmdbReady !== null) return tmdbReady;
	try {
		const cfg = await api("/config");
		tmdbReady = Boolean(cfg.tmdb);
	} catch {
		tmdbReady = false;
	}
	return tmdbReady;
}

function continueHTML() {
	const list = continueList();
	if (!list.length) return "";
	const cards = list
		.map((c) => {
			const pct = c.dur ? Math.min(100, Math.round((c.pos / c.dur) * 100)) : 0;
			const label = `${c.type === "tv" ? `S${c.season} E${c.episode}` : "Movie"}`;
			const image = c.backdrop
				? `<img src="${esc(img(c.backdrop, "w780"))}" alt="" loading="lazy">`
				: c.poster
					? `<img src="${esc(img(c.poster, "w500"))}" alt="" loading="lazy">`
					: "";
			return `<div class="cont-card" data-cont="${esc(c.key)}" role="button" tabindex="0">
				${image}
				<span class="cont-time">${clockText(c.pos)} / ${clockText(c.dur)}</span>
				<span class="cont-name">${esc(c.title)} · ${label}</span>
				<span class="cont-bar"><i style="width:${pct}%"></i></span>
			</div>`;
		})
		.join("");
	return `<div class="sec-head"><h2>Continue watching</h2></div><div class="cont">${cards}</div>`;
}

function rankedHTML(items) {
	if (!items || !items.length) return "";
	const rows = items
		.slice(0, 10)
		.map((item, i) => {
			const type = typeOf(item);
			const vote = Number(item.vote_average) > 0 ? Number(item.vote_average).toFixed(1) : "0.0";
			const poster = item.poster_path ? `<img src="${esc(img(item.poster_path, "w200"))}" alt="" loading="lazy">` : "";
			return `<div class="rank-item" data-type="${type}" data-id="${esc(item.id)}" role="button" tabindex="0">
				<span class="rank-num">${i + 1}</span>
				<span class="rank-body">
					<span class="rank-name">${esc(titleOf(item))}</span>
					<span class="rank-meta">
						<span class="star">★ ${vote}</span>
						<em>${type === "tv" ? "TV" : "MOVIE"}</em>
						<span>${count(item.vote_count)} votes</span>
					</span>
				</span>
				<span class="rank-poster">${poster}</span>
			</div>`;
		})
		.join("");
	return `<aside class="rank"><h2><i></i>Top Rated</h2>${rows}</aside>`;
}

async function renderHome() {
	box.innerHTML = `<div class="sec-head"><h2>Home</h2></div>${loadingGrid(12)}`;
	if (!(await checkTmdb())) {
		box.innerHTML = setupHTML();
		return;
	}
	try {
		const [tv, movies, top] = await Promise.all([
			api("/trending/tv/week"),
			api("/trending/movie/week"),
			api("/top/tv"),
		]);
		const shows = (tv.results || []).filter((x) => x.poster_path).slice(0, 12);
		const films = (movies.results || []).filter((x) => x.poster_path).slice(0, 12);
		const ranked = (top.results || []).filter((x) => x.vote_count > 50).slice(0, 10);
		box.innerHTML = `<div class="home-cols">
			<div>
				${continueHTML()}
				<div class="sec-head"><h2>Trending Shows</h2><small>This week</small></div>
				${gridHTML(shows)}
				<div class="sec-head"><h2>New Movies</h2><small>This week</small></div>
				${gridHTML(films)}
			</div>
			${rankedHTML(ranked)}
		</div>`;
	} catch (err) {
		box.innerHTML = `<div class="msg"><b>Could not load the movies</b>${esc(err.message)}</div>`;
	}
}

async function renderSearch(q) {
	qInput.value = q;
	if (!q) {
		box.innerHTML = `<div class="sec-head"><h2>Search</h2></div><div class="msg">Type a movie or show name in the box at the top.</div>`;
		return;
	}
	if (!(await checkTmdb())) {
		box.innerHTML = setupHTML();
		return;
	}
	box.innerHTML = `<div class="sec-head"><h2>Results for "${esc(q)}"</h2></div>${loadingGrid(12)}`;
	try {
		const data = await api("/search/multi?query=" + encodeURIComponent(q) + "&page=1");
		const items = (data.results || []).filter((x) => (x.media_type === "movie" || x.media_type === "tv") && x.poster_path);
		box.innerHTML = `<div class="sec-head"><h2>Results for "${esc(q)}"</h2><small>${items.length} titles</small></div>${gridHTML(items)}`;
	} catch (err) {
		box.innerHTML = `<div class="msg"><b>Search did not work</b>${esc(err.message)}</div>`;
	}
}

function renderList() {
	const list = savedList();
	const head = `<div class="sec-head"><h2>My list</h2>${list.length ? `<small>${list.length} titles</small>` : ""}</div>`;
	if (!list.length) {
		box.innerHTML = `${head}<div class="msg">Your list is empty. Open a movie or show and press "Add to my list".</div>`;
		return;
	}
	box.innerHTML = `${head}<div class="grid wide">${list
		.map(
			(item) => `<article class="card" data-type="${item.type}" data-id="${esc(item.id)}" role="button" tabindex="0">
				<div class="poster">
					${item.poster ? `<img src="${esc(img(item.poster, "w500"))}" alt="" loading="lazy">` : `<span class="none">${esc(item.title)}</span>`}
					<span class="badge"><i>★</i>${Number(item.vote).toFixed(1)}</span>
					<span class="badge type">${item.type === "tv" ? "TV" : "Movie"}</span>
				</div>
				<div class="card-title"><i class="dot"></i><span>${esc(item.title)}</span></div>
				<div class="card-meta"><b>${item.type === "tv" ? "TV" : "Movie"}</b>${item.year ? `<span>·</span><span>${esc(item.year)}</span>` : ""}</div>
			</article>`
		)
		.join("")}</div>`;
}

let detailState = { type: "movie", id: "", season: 1, data: null };

async function renderTitle(type, id) {
	box.innerHTML = `<a class="back" href="#/">Back</a><div class="msg">Loading...</div>`;
	if (!(await checkTmdb())) {
		box.innerHTML = `<a class="back" href="#/">Back</a>${setupHTML()}`;
		return;
	}
	let data;
	try {
		data = await api(`/${type}/${encodeURIComponent(id)}`);
	} catch (err) {
		box.innerHTML = `<a class="back" href="#/">Back</a><div class="msg"><b>Could not open this title</b>${esc(err.message)}</div>`;
		return;
	}
	const title = titleOf(data);
	const year = yearOf(data);
	const vote = Number(data.vote_average) > 0 ? Number(data.vote_average).toFixed(1) : "0.0";
	const genres = (data.genres || []).map((g) => `<span class="chip">${esc(g.name)}</span>`).join("");
	const bg = data.backdrop_path ? `style="background-image:url('${esc(img(data.backdrop_path, "w1280"))}')"` : "";
	const isTV = type === "tv";
	const metaBits = [
		`<span class="star">★ ${vote}</span>`,
		year ? `<span>${esc(year)}</span>` : "",
		isTV
			? `<span>${data.number_of_seasons || 1} season${(data.number_of_seasons || 1) > 1 ? "s" : ""}</span>`
			: data.runtime
				? `<span>${runtimeText(data.runtime)}</span>`
				: "",
		`<span class="pill">${isTV ? "TV" : "Movie"}</span>`,
	].filter(Boolean);
	detailState = { type, id: String(data.id), season: 1, data };
	const inMyList = inList(type, data.id);
	box.innerHTML = `
		<a class="back" href="#/"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>Back</a>
		<section class="detail">
			<div class="detail-bg" ${bg}></div>
			<div class="detail-in">
				<div class="detail-poster">${data.poster_path ? `<img src="${esc(img(data.poster_path, "w500"))}" alt="${esc(title)} poster">` : ""}</div>
				<div class="detail-body">
					<h1>${esc(title)}</h1>
					<div class="detail-meta">${metaBits.join("")}</div>
					<div class="chips">${genres}</div>
					<p class="overview">${esc(data.overview || "No description.")}</p>
					<div class="actions">
						${isTV ? "" : `<button class="btn primary" id="playMain"><svg viewBox="0 0 24 24"><path d="M7 4l12 8-12 8z"/></svg>Play</button>`}
						<button class="btn" id="listBtn"><svg viewBox="0 0 24 24"><path d="M6 4h12v17l-6-4-6 4z"/></svg>${inMyList ? "In my list" : "Add to my list"}</button>
					</div>
				</div>
			</div>
		</section>
		${isTV ? `<div id="seasonBox"></div>` : ""}`;

	box.querySelector("#listBtn").onclick = (e) => {
		toggleList(data);
		e.currentTarget.innerHTML = `<svg viewBox="0 0 24 24"><path d="M6 4h12v17l-6-4-6 4z"/></svg>${inList(type, data.id) ? "In my list" : "Add to my list"}`;
	};
	const main = box.querySelector("#playMain");
	if (main) {
		main.onclick = () =>
			startPlay({ type: "movie", id: data.id, title, poster: data.poster_path, backdrop: data.backdrop_path });
	}
	if (isTV) await renderSeason(data, 1);
}

async function renderSeason(show, seasonNumber) {
	const holder = document.getElementById("seasonBox");
	if (!holder) return;
	detailState.season = seasonNumber;
	holder.innerHTML = `<div class="sec-head"><h2>Episodes</h2></div><div class="empty">Loading episodes...</div>`;
	const seasons = (show.seasons || []).filter((s) => s.season_number > 0);
	const options = seasons.length
		? seasons
		: [{ season_number: 1, name: "Season 1" }];
	let info;
	try {
		info = await api(`/tv/${encodeURIComponent(show.id)}/season/${seasonNumber}`);
	} catch (err) {
		holder.innerHTML = `<div class="sec-head"><h2>Episodes</h2></div><div class="msg"><b>Could not load episodes</b>${esc(err.message)}</div>`;
		return;
	}
	const episodes = info.episodes || [];
	const title = titleOf(show);
	holder.innerHTML = `<div class="episodes">
		<div class="ep-head">
			<h3>${episodes.length} episodes</h3>
			<select id="seasonSel" aria-label="Season">${options
				.map(
					(s) =>
						`<option value="${s.season_number}"${s.season_number === seasonNumber ? " selected" : ""}>${esc(s.name || "Season " + s.season_number)}</option>`
				)
				.join("")}</select>
		</div>
		<div class="ep-list">${
			episodes.length
				? episodes
						.map(
							(ep) => `<div class="ep">
					${ep.still_path ? `<img src="${esc(img(ep.still_path, "w300"))}" alt="" loading="lazy">` : `<img alt="">`}
					<span class="ep-body"><b>${ep.episode_number}. ${esc(ep.name || "Episode " + ep.episode_number)}</b>
					<small>${ep.runtime ? runtimeText(ep.runtime) + " · " : ""}${esc((ep.overview || "").slice(0, 110))}</small></span>
					<button type="button" class="ep-play" data-ep="${ep.episode_number}">Play</button>
				</div>`
						)
						.join("")
				: `<div class="empty" style="padding:16px">No episodes in this season.</div>`
		}</div></div>`;
	const sel = holder.querySelector("#seasonSel");
	if (sel) sel.onchange = () => renderSeason(show, Number(sel.value));
	holder.querySelectorAll(".ep-play").forEach((btn) => {
		btn.onclick = () =>
			startPlay({
				type: "tv",
				id: show.id,
				title,
				poster: show.poster_path,
				backdrop: show.backdrop_path,
				season: seasonNumber,
				episode: Number(btn.dataset.ep),
			});
	});
}

/* ---------- player ---------- */

const P = { streams: [], index: -1, hls: null, item: null, seek: 0, lastSave: 0, token: 0 };

function showPlayerMsg(title, text) {
	pMsg.innerHTML = `<b>${esc(title)}</b>${esc(text || "")}`;
	pMsg.hidden = false;
}

function clearPlayerMsg() {
	pMsg.hidden = true;
	pMsg.innerHTML = "";
}

function closePlayer() {
	P.token++;
	if (video.duration && Number.isFinite(video.duration) && video.currentTime > 5) {
		saveProgress(P.item, video.currentTime, video.duration);
	}
	video.pause();
	video.removeAttribute("src");
	video.load();
	if (P.hls) {
		try {
			P.hls.destroy();
		} catch {}
		P.hls = null;
	}
	playerEl.hidden = true;
	P.streams = [];
	P.index = -1;
	P.item = null;
	if (location.hash.startsWith("#/title")) route();
	else renderHome();
}

function proxyUrl(stream) {
	let url = `${API}/proxy?url=${encodeURIComponent(stream.url)}`;
	if (stream.headers) url += `&headers=${encodeURIComponent(JSON.stringify(stream.headers))}`;
	return url;
}

function renderServers() {
	pServers.innerHTML = P.streams
		.map((s, i) => `<button type="button" data-i="${i}" title="${esc(s.url)}">${esc(s.providerName || s.provider || "Server " + (i + 1))}</button>`)
		.join("");
	pServers.querySelectorAll("button").forEach((b) => {
		b.onclick = () => playStream(Number(b.dataset.i));
	});
}

async function startPlay(item, opts = {}) {
	const token = ++P.token;
	P.item = {
		type: item.type,
		id: item.id,
		title: item.title,
		poster: item.poster || "",
		backdrop: item.backdrop || "",
		season: item.season || 0,
		episode: item.episode || 0,
	};
	P.seek = Number(opts.pos) || 0;
	P.lastSave = 0;
	P.streams = [];
	P.index = -1;
	clearPlayerMsg();
	pServers.innerHTML = "";
	playerEl.hidden = false;
	video.pause();
	video.removeAttribute("src");
	video.load();
	if (P.hls) {
		try {
			P.hls.destroy();
		} catch {}
		P.hls = null;
	}
	const label = P.item.type === "tv" ? `${P.item.title} · S${P.item.season} E${P.item.episode}` : P.item.title;
	pTitle.textContent = label;
	pStatus.textContent = "Looking for servers...";
	const path =
		P.item.type === "movie"
			? `/stream/movie/${encodeURIComponent(P.item.id)}`
			: `/stream/tv/${encodeURIComponent(P.item.id)}/${P.item.season}/${P.item.episode}`;
	let data;
	try {
		data = await api(path);
	} catch (err) {
		if (token !== P.token) return;
		pStatus.textContent = "Error";
		showPlayerMsg("Could not find a stream", err.message);
		return;
	}
	if (token !== P.token) return;
	P.streams = data.streams || [];
	if (!P.streams.length) {
		pStatus.textContent = "No server";
		showPlayerMsg("No working server was found", "Try again in a minute. Some servers go down for a short time.");
		return;
	}
	pStatus.textContent = P.streams.length + " server" + (P.streams.length > 1 ? "s" : "") + " found";
	renderServers();
	playStream(0);
}

function playStream(i) {
	if (!P.streams[i]) return;
	P.index = i;
	pServers.querySelectorAll("button").forEach((b) => b.classList.toggle("on", Number(b.dataset.i) === i));
	clearPlayerMsg();
	if (P.hls) {
		try {
			P.hls.destroy();
		} catch {}
		P.hls = null;
	}
	const stream = P.streams[i];
	const url = proxyUrl(stream);
	const token = P.token;
	const failed = (why) => {
		if (token !== P.token) return;
		if (P.index + 1 < P.streams.length) playStream(P.index + 1);
		else {
			pStatus.textContent = "Playback failed";
			showPlayerMsg("No server would play", why || "All servers failed for this title.");
		}
	};
	const applySeek = () => {
		if (P.seek > 2 && Number.isFinite(video.duration) && P.seek < video.duration - 5) {
			try {
				video.currentTime = P.seek;
			} catch {}
		}
		P.seek = 0;
	};
	video.onerror = () => failed("The video did not load.");
	video.onloadedmetadata = applySeek;
	const isHls = stream.type !== "file";
	if (isHls && window.Hls && window.Hls.isSupported()) {
		const hls = new Hls({ maxBufferLength: 30 });
		P.hls = hls;
		hls.on(Hls.Events.MANIFEST_PARSED, () => {
			pStatus.textContent = "";
			video.play().catch(() => {});
		});
		hls.on(Hls.Events.ERROR, (_e, data) => {
			if (data && data.fatal) failed("The stream stopped: " + (data.details || "unknown error"));
		});
		hls.loadSource(url);
		hls.attachMedia(video);
	} else {
		video.src = url;
		video.play().catch(() => {});
	}
}

video.addEventListener("timeupdate", () => {
	if (!P.item || playerEl.hidden) return;
	const now = Date.now();
	if (now - P.lastSave < 4000) return;
	if (!Number.isFinite(video.duration) || video.duration < 10) return;
	P.lastSave = now;
	saveProgress(P.item, video.currentTime, video.duration);
});

document.getElementById("pBack").onclick = closePlayer;
document.addEventListener("keydown", (e) => {
	if (e.key === "Escape" && !playerEl.hidden) closePlayer();
});

/* ---------- router ---------- */

function setNav(route) {
	document.querySelectorAll(".rail-btn").forEach((b) => {
		b.classList.toggle("on", b.dataset.nav === route);
	});
}

async function route() {
	if (!playerEl.hidden) return; // player is open over the page
	const hash = location.hash.replace(/^#/, "") || "/";
	const [pathPart, queryPart] = hash.split("?");
	const params = new URLSearchParams(queryPart || "");
	const parts = pathPart.split("/").filter(Boolean);
	const head = parts[0] || "home";
	setNav(head === "title" ? "home" : head);
	try {
		if (head === "home") await renderHome();
		else if (head === "search") await renderSearch(params.get("q") || "");
		else if (head === "list") renderList();
		else if (head === "title") await renderTitle(parts[1] === "tv" ? "tv" : "movie", parts[2]);
		else await renderHome();
	} catch (err) {
		box.innerHTML = `<div class="msg"><b>Something went wrong</b>${esc(err.message)}</div>`;
	}
}

/* ---------- clicks and keys ---------- */

box.addEventListener("click", (event) => {
	const cont = event.target.closest("[data-cont]");
	if (cont) {
		const entry = continueList().find((x) => x.key === cont.dataset.cont);
		if (entry) {
			startPlay(
				{
					type: entry.type,
					id: entry.id,
					title: entry.title,
					poster: entry.poster,
					backdrop: entry.backdrop,
					season: entry.season,
					episode: entry.episode,
				},
				{ pos: entry.pos }
			);
		}
		return;
	}
	const card = event.target.closest(".card, .rank-item");
	if (card && card.dataset.id) {
		location.hash = `#/title/${card.dataset.type}/${encodeURIComponent(card.dataset.id)}`;
	}
});

box.addEventListener("keydown", (event) => {
	if (event.key !== "Enter") return;
	const el = event.target.closest(".card, .rank-item, .cont-card");
	if (el) el.click();
});

document.getElementById("searchForm").addEventListener("submit", (event) => {
	event.preventDefault();
	const q = qInput.value.trim();
	if (!q) return;
	location.hash = "#/search?q=" + encodeURIComponent(q);
});

window.addEventListener("hashchange", route);
route();
