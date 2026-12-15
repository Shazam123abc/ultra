/* Music app: Tidal search and metadata from /api/music, audio from YouTube. */

const $ = (s, r = document) => r.querySelector(s);
const icon = (name) => `<svg class="ic" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const content = $("#content");
const qInput = $("#q");

const state = {
	queue: [],
	index: -1,
	playing: false,
	started: false,
	shuffle: false,
	repeat: "off",
	liked: read("ms.liked", []),
	recent: read("ms.recent", []),
	playlists: read("ms.pl", []),
	mixes: [],
};

function read(key, fallback) {
	try {
		const raw = localStorage.getItem(key);
		return raw ? JSON.parse(raw) : fallback;
	} catch {
		return fallback;
	}
}
function write(key, value) {
	try {
		localStorage.setItem(key, JSON.stringify(value));
	} catch {}
}

const esc = (s) =>
	String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const art = (url) => (url ? "/api/music/art?u=" + encodeURIComponent(url) : "");

function fmt(sec) {
	sec = Math.max(0, Math.round(Number(sec) || 0));
	const m = Math.floor(sec / 60);
	const s = sec % 60;
	return m + ":" + String(s).padStart(2, "0");
}

async function api(path) {
	const res = await fetch(path);
	if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "Request failed");
	return res.json();
}

function toast(msg) {
	const box = $("#toast");
	box.textContent = msg;
	box.hidden = false;
	clearTimeout(toast.timer);
	toast.timer = setTimeout(() => (box.hidden = true), 2600);
}

/* ---------------- player ---------------- */

const audio = document.getElementById("audio");

function current() {
	return state.queue[state.index] || null;
}

async function playList(tracks, start = 0) {
	if (!tracks || !tracks.length) return;
	state.queue = tracks.slice();
	state.index = Math.max(0, Math.min(start, tracks.length - 1));
	await startTrack();
}

async function startTrack() {
	const track = current();
	if (!track) return;
	paintTrack(track);
	remember(track);
	$("#nowSource").textContent = "Loading preview…";
	try {
		const data = await api("/api/music/preview?q=" + encodeURIComponent(track.title + " " + track.artist));
		if (current() !== track) return;
		audio.src = data.url;
		audio.volume = Number($("#bVol").value) / 100;
		$("#nowSource").textContent = "30-second preview";
		audio.play().catch(() => toast("Press play to start this song."));
	} catch {
		$("#nowSource").textContent = "No preview for this song";
		toast("No preview for this song.");
		setPlaying(false);
	}
}

audio.addEventListener("play", () => setPlaying(true));
	audio.addEventListener("pause", () => setPlaying(false));
	audio.addEventListener("timeupdate", () => paintTime(audio.currentTime, audio.duration || current()?.duration || 0));
	audio.addEventListener("ended", () => onEnded());
	audio.addEventListener("error", () => {
		if (!audio.src) return;
		toast("This preview will not play.");
		setPlaying(false);
	});

function setPlaying(on) {
	state.playing = on;
	const glyph = icon(on ? "pause" : "play");
	$("#bPlay").innerHTML = glyph;
	$("#nowPlay").innerHTML = glyph;
	tellParent();
}

/* Bridge for the mini player in the My Browser top bar. */
function musicState() {
	const t = current();
	return { has: !!t, title: t ? t.title : "", artist: t ? t.artist : "", playing: !audio.paused && !!t };
}

function tellParent() {
	try {
		parent.postMessage({ type: "mb-music", ...musicState() }, "*");
	} catch {}
}

window.musicBridge = { state: musicState, toggle, next, prev };

function onEnded() {
	if (state.repeat === "one") {
		audio.currentTime = 0;
		audio.play().catch(() => {});
		return;
	}
	next();
}

function next() {
	if (!state.queue.length) return;
	if (state.shuffle) {
		let i = state.index;
		if (state.queue.length > 1) while (i === state.index) i = Math.floor(Math.random() * state.queue.length);
		state.index = i;
	} else if (state.index + 1 < state.queue.length) state.index++;
	else if (state.repeat === "all") state.index = 0;
	else return setPlaying(false);
	startTrack();
}

function prev() {
	if (!state.queue.length) return;
	if (audio.currentTime > 4) {
		audio.currentTime = 0;
		return;
	}
	state.index = state.index > 0 ? state.index - 1 : state.queue.length - 1;
	startTrack();
}

function toggle() {
	if (!current()) {
		if (state.queue.length) startTrack();
		return;
	}
	if (audio.paused) audio.play().catch(() => toast("Press play to start this song."));
	else audio.pause();
}

function paintTime(cur, dur) {
	const pct = dur ? Math.min(1000, Math.round((cur / dur) * 1000)) : 0;
	for (const id of ["#bSeek", "#nowSeek"]) {
		const el = $(id);
		if (el && document.activeElement !== el) el.value = pct;
	}
	$("#bCur").textContent = fmt(cur);
	$("#bDur").textContent = fmt(dur);
	$("#nowCur").textContent = fmt(cur);
	$("#nowDur").textContent = fmt(dur);
}

function seekTo(pct) {
	const dur = audio.duration || current()?.duration || 0;
	if (dur) audio.currentTime = (dur * pct) / 1000;
}

function paintTrack(track) {
	const cover = art(track.cover);
	for (const [id, tag] of [["#barCover", "div"], ["#nowCover", "div"]]) {
		const el = $(id);
		if (!el) continue;
		el.innerHTML = cover ? `<img src="${esc(cover)}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:inherit">` : icon("note");
	}
	$("#barTitle").textContent = track.title;
	$("#barArtist").textContent = track.artist;
	$("#nowTitle").textContent = track.title;
	$("#nowArtist").textContent = track.artist;
	$("#nowDur").textContent = fmt(track.duration);
	paintLikes();
	document.querySelectorAll(".row").forEach((row) => row.classList.toggle("playing", row.dataset.id === String(track.id)));
	tellParent();
}

function paintLikes() {
	const track = current();
	const on = track && isLiked(track.id);
	for (const id of ["#barLike", "#nowLike"]) {
		const el = $(id);
		if (!el) continue;
		el.classList.toggle("on", !!on);
		el.innerHTML = icon("heart");
	}
}

function isLiked(id) {
	return state.liked.some((t) => String(t.id) === String(id));
}

function toggleLike(track) {
	if (!track) return;
	if (isLiked(track.id)) state.liked = state.liked.filter((t) => String(t.id) !== String(track.id));
	else state.liked.unshift(track);
	write("ms.liked", state.liked);
	paintLikes();
	document.querySelectorAll(".row .lk").forEach((b) => {
		const on = isLiked(b.dataset.id);
		b.classList.toggle("on", on);
		b.innerHTML = icon("heart");
	});
	if (location.hash.startsWith("#/library")) render();
}

function remember(track) {
	state.recent = [track, ...state.recent.filter((t) => String(t.id) !== String(track.id))].slice(0, 12);
	write("ms.recent", state.recent);
}

/* ---------------- pieces ---------------- */

function trackRow(track, i, list) {
	const row = document.createElement("div");
	row.className = "row";
	row.dataset.id = track.id;
	row.innerHTML = `
		<span class="n">${i + 1}</span>
		<img class="art" src="${esc(art(track.cover))}" alt="" loading="lazy">
		<div class="t"><b>${esc(track.title)}</b><small>${esc(track.artist)}</small></div>
		<span class="al">${esc(track.album || "")}</span>
		<span class="d">${fmt(track.duration)}</span>
		<button class="lk${isLiked(track.id) ? " on" : ""}" data-id="${esc(track.id)}" aria-label="Save song">${icon("heart")}</button>`;
	row.onclick = (e) => {
		if (e.target.closest(".lk")) {
			toggleLike(track);
			return;
		}
		playList(list, i);
	};
	return row;
}

function rows(tracks) {
	const box = document.createElement("div");
	box.className = "rows";
	tracks.forEach((t, i) => box.appendChild(trackRow(t, i, tracks)));
	return box;
}

function albumCard(a) {
	const card = document.createElement("button");
	card.className = "card";
	card.innerHTML = `
		<img class="art" src="${esc(art(a.cover))}" alt="" loading="lazy">
		<b>${esc(a.title)}</b>
		<small>${esc(a.year || "")}${a.year && a.artist ? " · " : ""}${esc(a.artist || "")}</small>`;
	card.onclick = () => (location.hash = "#/album/" + a.id);
	return card;
}

function artistCard(a) {
	const card = document.createElement("button");
	card.className = "card";
	card.innerHTML = `
		<img class="art" src="${esc(art(a.cover))}" alt="" loading="lazy" style="border-radius:50%">
		<b>${esc(a.name)}</b><small>Artist</small>`;
	card.onclick = () => (location.hash = "#/artist/" + a.id);
	return card;
}

function mixCard(mix) {
	const card = document.createElement("button");
	card.className = "card";
	card.innerHTML = `<div class="collage"></div><b>${esc(mix.name)}</b><small>${esc(mix.desc || "Mix")}</small>`;
	card.onclick = () => (location.hash = "#/mix/" + mix.id);
	fillCollage(card.querySelector(".collage"), mix.id);
	return card;
}

const mixCache = new Map();
async function mixData(id) {
	if (!mixCache.has(id)) mixCache.set(id, api("/api/music/mix/" + id));
	return mixCache.get(id);
}

async function fillCollage(box, id) {
	try {
		const mix = await mixData(id);
		box.innerHTML = mix.tracks
			.slice(0, 4)
			.map((t) => `<img src="${esc(art(t.cover))}" alt="" loading="lazy">`)
			.join("");
	} catch {
		box.innerHTML = "";
	}
}

async function fillTile(img, id) {
	try {
		const mix = await mixData(id);
		const cover = mix.tracks[0]?.cover;
		if (cover) img.src = art(cover);
	} catch {}
}

function tile(name, sub, id, liked) {
	const btn = document.createElement("button");
	btn.className = "tile" + (liked ? " liked" : "");
	btn.innerHTML = `<img class="art" alt=""><b>${esc(name)}</b>`;
	btn.onclick = () => {
		if (liked) location.hash = "#/library";
		else location.hash = "#/mix/" + id;
	};
	if (!liked) fillTile(btn.querySelector("img"), id);
	return btn;
}

/* ---------------- pages ---------------- */

function greeting() {
	const h = new Date().getHours();
	return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

async function renderHome() {
	content.innerHTML = `<h1 class="greet">${greeting()}</h1><div class="tiles" id="tiles"></div>
		<h2 class="sec">Made for you</h2><div class="cards" id="mixes"></div>
		<h2 class="sec">Trending now</h2><div id="trend"></div>
		<h2 class="sec">New albums</h2><div class="cards" id="newalbums"></div>`;

	const tiles = $("#tiles");
	tiles.appendChild(tile("Liked Songs", "", "", true));
	state.mixes.slice(0, 5).forEach((m) => tiles.appendChild(tile(m.name, m.desc, m.id, false)));

	$("#mixes").append(...state.mixes.slice(0, 4).map(mixCard));

	try {
		const data = await api("/api/music/browse");
		$("#trend").replaceChildren(rows(data.trending.slice(0, 10)));
		$("#newalbums").replaceChildren(...data.albums.slice(0, 8).map(albumCard));
	} catch {
		$("#trend").innerHTML = `<p class="empty">Could not load the music list. Try again in a moment.</p>`;
	}
}

async function renderSearch(q) {
	if (!q) {
		content.innerHTML = `<h1 class="greet">Search</h1><p class="empty">Type a song, album or artist name.</p>`;
		return;
	}
	content.innerHTML = `<h1 class="greet">Results for “${esc(q)}”</h1><p class="empty">Searching…</p>`;
	try {
		const data = await api("/api/music/search?q=" + encodeURIComponent(q));
		content.innerHTML = `<h1 class="greet">Results for “${esc(q)}”</h1>`;
		if (!data.tracks.length && !data.albums.length && !data.artists.length) {
			content.innerHTML += `<p class="empty">Nothing found. Try another spelling.</p>`;
			return;
		}
		if (data.tracks.length) {
			content.insertAdjacentHTML("beforeend", `<h2 class="sec">Songs</h2>`);
			content.appendChild(rows(data.tracks));
		}
		if (data.artists.length) {
			content.insertAdjacentHTML("beforeend", `<h2 class="sec">Artists</h2><div class="cards" id="sArtists"></div>`);
			$("#sArtists").append(...data.artists.map(artistCard));
		}
		if (data.albums.length) {
			content.insertAdjacentHTML("beforeend", `<h2 class="sec">Albums</h2><div class="cards" id="sAlbums"></div>`);
			$("#sAlbums").append(...data.albums.map(albumCard));
		}
	} catch {
		content.innerHTML = `<h1 class="greet">Results for “${esc(q)}”</h1><p class="empty">Search failed. Try again.</p>`;
	}
}

function renderLibrary() {
	content.innerHTML = `<h1 class="greet">Your Library</h1>`;
	if (state.liked.length) {
		content.insertAdjacentHTML("beforeend", `<h2 class="sec">Liked Songs <small>${state.liked.length} songs</small></h2>`);
		content.appendChild(rows(state.liked));
	} else {
		content.insertAdjacentHTML("beforeend", `<p class="empty">Songs you like show up here. Press the heart on a song.</p>`);
	}
	if (state.recent.length) {
		content.insertAdjacentHTML("beforeend", `<h2 class="sec">Recently played</h2><div class="cards" id="rec"></div>`);
		$("#rec").append(
			...state.recent.map((t) => {
				const card = document.createElement("button");
				card.className = "card";
				card.innerHTML = `<img class="art" src="${esc(art(t.cover))}" alt="" loading="lazy"><b>${esc(t.title)}</b><small>${esc(t.artist)}</small>`;
				card.onclick = () => playList([t], 0);
				return card;
			}),
		);
	}
	if (state.playlists.length) {
		content.insertAdjacentHTML("beforeend", `<h2 class="sec">Your playlists</h2><div class="cards" id="pls"></div>`);
		$("#pls").append(
			...state.playlists.map((p) => {
				const card = document.createElement("button");
				card.className = "card";
				card.innerHTML = `<img class="art" src="${esc(art(p.tracks[0]?.cover || ""))}" alt=""><b>${esc(p.name)}</b><small>${p.tracks.length} songs</small>`;
				card.onclick = () => (location.hash = "#/playlist/" + p.id);
				return card;
			}),
		);
	}
}

async function renderAlbum(id) {
	content.innerHTML = `<p class="empty">Loading…</p>`;
	try {
		const data = await api("/api/music/album/" + id);
		const a = data.album;
		content.innerHTML = `
			<div class="hero">
				<img src="${esc(art(a.cover))}" alt="">
				<div><div class="kind">Album</div><h1>${esc(a.title)}</h1>
				<p>${esc(a.artist || "")}${a.year ? " · " + esc(a.year) : ""} · ${data.tracks.length} songs</p>
				<div class="acts"><button class="btn" id="playAll">${icon("play")} Play</button></div></div>
			</div>`;
		content.appendChild(rows(data.tracks));
		$("#playAll").onclick = () => playList(data.tracks, 0);
	} catch {
		content.innerHTML = `<p class="empty">Could not load this album.</p>`;
	}
}

async function renderArtist(id) {
	content.innerHTML = `<p class="empty">Loading…</p>`;
	try {
		const data = await api("/api/music/artist/" + id);
		content.innerHTML = `
			<div class="hero">
				<img src="${esc(art(data.artist.cover))}" alt="" style="border-radius:50%">
				<div><div class="kind">Artist</div><h1>${esc(data.artist.name)}</h1>
				<p>${data.tracks.length} popular songs</p>
				<div class="acts"><button class="btn" id="playAll">${icon("play")} Play</button></div></div>
			</div>`;
		if (data.tracks.length) content.appendChild(rows(data.tracks));
		if (data.albums.length) {
			content.insertAdjacentHTML("beforeend", `<h2 class="sec">Albums</h2><div class="cards" id="aAlbums"></div>`);
			$("#aAlbums").append(...data.albums.map(albumCard));
		}
		$("#playAll").onclick = () => playList(data.tracks, 0);
	} catch {
		content.innerHTML = `<p class="empty">Could not load this artist.</p>`;
	}
}

async function renderMix(id) {
	content.innerHTML = `<p class="empty">Loading…</p>`;
	try {
		const mix = await mixData(id);
		content.innerHTML = `
			<div class="hero">
				<img src="${esc(art(mix.tracks[0]?.cover || ""))}" alt="">
				<div><div class="kind">Mix</div><h1>${esc(mix.name)}</h1>
				<p>${esc(mix.desc || "")} · ${mix.tracks.length} songs</p>
				<div class="acts"><button class="btn" id="playAll">${icon("play")} Play</button></div></div>
			</div>`;
		content.appendChild(rows(mix.tracks));
		$("#playAll").onclick = () => playList(mix.tracks, 0);
	} catch {
		content.innerHTML = `<p class="empty">Could not load this mix.</p>`;
	}
}

function renderPlaylist(id) {
	const p = state.playlists.find((x) => x.id === id);
	if (!p) {
		content.innerHTML = `<p class="empty">This playlist is gone.</p>`;
		return;
	}
	content.innerHTML = `
		<div class="hero">
			<img src="${esc(art(p.tracks[0]?.cover || ""))}" alt="">
			<div><div class="kind">Playlist</div><h1>${esc(p.name)}</h1>
			<p>${p.tracks.length} songs</p>
			<div class="acts"><button class="btn" id="playAll">${icon("play")} Play</button><button class="btn ghost" id="del">Delete</button></div></div>
		</div>`;
	if (p.tracks.length) content.appendChild(rows(p.tracks));
	else content.insertAdjacentHTML("beforeend", `<p class="empty">This playlist is empty.</p>`);
	$("#playAll").onclick = () => playList(p.tracks, 0);
	$("#del").onclick = () => {
		state.playlists = state.playlists.filter((x) => x.id !== id);
		write("ms.pl", state.playlists);
		paintRail();
		location.hash = "#/library";
	};
}

/* ---------------- rail ---------------- */

function paintRail() {
	const list = $("#plList");
	list.innerHTML = "";
	const liked = document.createElement("button");
	liked.className = "pl liked";
	liked.innerHTML = `<span class="art">${icon("heart")}</span><span class="txt"><b>Liked Songs</b><small>Playlist · ${state.liked.length} songs</small></span>`;
	liked.onclick = () => (location.hash = "#/library");
	list.appendChild(liked);

	state.mixes.forEach((m) => {
		const b = document.createElement("button");
		b.className = "pl";
		b.innerHTML = `<img class="art" alt=""><span class="txt"><b>${esc(m.name)}</b><small>Mix</small></span>`;
		b.onclick = () => (location.hash = "#/mix/" + m.id);
		list.appendChild(b);
		fillTile(b.querySelector("img"), m.id);
	});

	state.playlists.forEach((p) => {
		const b = document.createElement("button");
		b.className = "pl";
		b.innerHTML = `<span class="art">${icon("note")}</span><span class="txt"><b>${esc(p.name)}</b><small>Playlist · ${p.tracks.length} songs</small></span>`;
		b.onclick = () => (location.hash = "#/playlist/" + p.id);
		list.appendChild(b);
	});
}

/* ---------------- routing ---------------- */

function route() {
	const hash = location.hash || "#/";
	const [path, query] = hash.slice(2).split("?");
	const parts = path.split("/").filter(Boolean);
	document.querySelectorAll(".nv").forEach((a) => a.classList.remove("on"));
	if (!parts.length) {
		$('[data-nav="home"]').classList.add("on");
		renderHome();
	} else if (parts[0] === "search") {
		$('[data-nav="search"]').classList.add("on");
		const q = new URLSearchParams(query || "").get("q") || "";
		if (qInput.value !== q) qInput.value = q;
		renderSearch(q);
	} else if (parts[0] === "library") {
		$('[data-nav="library"]').classList.add("on");
		renderLibrary();
	} else if (parts[0] === "album") renderAlbum(parts[1]);
	else if (parts[0] === "artist") renderArtist(parts[1]);
	else if (parts[0] === "mix") renderMix(parts[1]);
	else if (parts[0] === "playlist") renderPlaylist(parts[1]);
	else renderHome();
	content.scrollTop = 0;
}

/* ---------------- wiring ---------------- */

function bind() {
	$("#bPlay").onclick = toggle;
	$("#nowPlay").onclick = toggle;
	$("#bNext").onclick = next;
	$("#nowNext").onclick = next;
	$("#bPrev").onclick = prev;
	$("#nowPrev").onclick = prev;

	const shuf = () => {
		state.shuffle = !state.shuffle;
		$("#bShuf").classList.toggle("on", state.shuffle);
		$("#nowShuf").classList.toggle("on", state.shuffle);
	};
	$("#bShuf").onclick = shuf;
	$("#nowShuf").onclick = shuf;

	const rep = () => {
		state.repeat = state.repeat === "off" ? "all" : state.repeat === "all" ? "one" : "off";
		const on = state.repeat !== "off";
		$("#bRep").classList.toggle("on", on);
		$("#nowRep").classList.toggle("on", on);
		$("#bRep").title = "Repeat: " + state.repeat;
	};
	$("#bRep").onclick = rep;
	$("#nowRep").onclick = rep;

	$("#bSeek").oninput = (e) => seekTo(Number(e.target.value));
	$("#nowSeek").oninput = (e) => seekTo(Number(e.target.value));
	$("#bVol").oninput = (e) => {
		audio.volume = Number(e.target.value) / 100;
	};

	$("#barLike").onclick = () => toggleLike(current());
	$("#nowLike").onclick = () => toggleLike(current());

	$("#bQueue").onclick = () => {
		if (!state.queue.length) return toast("The queue is empty.");
		toast("Queue: " + state.queue.length + " songs");
	};

	$("#plAdd").onclick = () => {
		if (!state.queue.length) return toast("Play a song first, then save the queue.");
		const name = prompt("Playlist name", "My playlist " + (state.playlists.length + 1));
		if (!name) return;
		state.playlists.unshift({ id: "p" + Date.now().toString(36), name: name.slice(0, 40), tracks: state.queue.slice() });
		write("ms.pl", state.playlists);
		paintRail();
		toast("Playlist saved.");
	};

	let timer = null;
	qInput.oninput = () => {
		clearTimeout(timer);
		const q = qInput.value.trim();
		timer = setTimeout(() => {
			if (!q) return;
			location.hash = "#/search?q=" + encodeURIComponent(q);
		}, 450);
	};
	qInput.onkeydown = (e) => {
		if (e.key === "Enter") {
			const q = qInput.value.trim();
			if (q) location.hash = "#/search?q=" + encodeURIComponent(q);
		}
	};

	$("#back").onclick = () => history.back();
	$("#fwd").onclick = () => history.forward();
	window.addEventListener("hashchange", route);
}

async function boot() {
	bind();
	try {
		const data = await api("/api/music/browse");
		state.mixes = data.mixes;
	} catch {
		state.mixes = [];
	}
	paintRail();
	route();
	paintLikes();
}

boot();
