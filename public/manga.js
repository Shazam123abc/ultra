/* My Browser manga section.
   Views live in the URL hash: #/ , #/latest , #/popular , #/library ,
   #/search?q= , #/title/<id> , #/read/<chapterId>?title=<id>&n=<number> */

const API = "/api/manga";
const box = document.getElementById("content");
const qInput = document.getElementById("q");
const toastEl = document.getElementById("toast");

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
	let data = null;
	try {
		data = await reply.json();
	} catch {
		data = {};
	}
	if (!reply.ok) throw new Error(data.error || "The server said " + reply.status);
	return data;
}

function loading(kind = "grid") {
	if (kind === "list") return `<div class="msg">Loading...</div>`;
	const n = kind === "strip" ? 8 : 12;
	return `<div class="skeleton">${'<div class="sk"></div>'.repeat(n)}</div>`;
}

function emptyState(title, text) {
	return `<div class="msg"><b>${esc(title)}</b>${esc(text || "")}</div>`;
}

function cardHTML(item) {
	const img = item.cover
		? `<img src="${esc(item.cover)}" alt="${esc(item.title)} cover" loading="lazy">`
		: `<span class="nophoto">No cover</span>`;
	const tag = item.tags && item.tags.length ? esc(item.tags.slice(0, 2).join(" · ")) : esc(item.author || "Manga");
	const badge = item.lastChapter ? `<span class="badge">Ch. ${esc(item.lastChapter)}</span>` : "";
	return `<article class="card" data-id="${esc(item.id)}" role="button" tabindex="0" aria-label="${esc(item.title)}">
		<div class="thumb">${img}${badge}</div>
		<b>${esc(item.title)}</b><small>${tag}</small>
	</article>`;
}

function gridHTML(items) {
	if (!items || !items.length) return emptyState("Nothing here yet", "Try a different search.");
	return `<div class="grid">${items.map(cardHTML).join("")}</div>`;
}

function stripHTML(items) {
	if (!items || !items.length) return "";
	return `<div class="strip">${items.map(cardHTML).join("")}</div>`;
}

/* ---------- views ---------- */

async function renderHome() {
	box.innerHTML = `
		<section class="hero">
			<div>
				<span class="kicker">MangaDex catalogue</span>
				<h1>Read manga inside My Browser</h1>
				<p>Search thousands of titles, pick a chapter and read it here. No account and no downloads are needed.</p>
			</div>
			<div class="cta">
				<button class="btn primary" data-route="popular">Popular now</button>
				<button class="btn" data-route="library">My library</button>
			</div>
		</section>
		<div class="sec-head"><h2>Latest updates</h2><a href="#/latest">See all</a></div>
		<div id="homeLatest">${loading("strip")}</div>
		<div class="sec-head"><h2>Recommended</h2><small>Most followed titles</small></div>
		<div id="homePop">${loading()}</div>`;
	try {
		const [latest, popular] = await Promise.all([api("/latest?limit=12"), api("/popular?limit=12")]);
		document.getElementById("homeLatest").innerHTML = stripHTML(latest.items);
		document.getElementById("homePop").innerHTML = gridHTML(popular.items);
	} catch (err) {
		document.getElementById("homeLatest").innerHTML = emptyState("MangaDex did not answer", err.message);
		document.getElementById("homePop").innerHTML = "";
	}
}

async function renderLatest() {
	box.innerHTML = `
		<div class="sec-head"><h2>Latest updates</h2><small>New chapters first</small></div>
		<div id="latestList">${loading()}</div>`;
	try {
		const data = await api("/latest?limit=30");
		document.getElementById("latestList").innerHTML = gridHTML(data.items);
	} catch (err) {
		document.getElementById("latestList").innerHTML = emptyState("Could not load the list", err.message);
	}
}

async function renderPopular() {
	box.innerHTML = `
		<div class="sec-head"><h2>Popular manga</h2><small>Most followed titles</small></div>
		<div id="popList">${loading()}</div>`;
	try {
		const data = await api("/popular?limit=30");
		document.getElementById("popList").innerHTML = gridHTML(data.items);
	} catch (err) {
		document.getElementById("popList").innerHTML = emptyState("Could not load the list", err.message);
	}
}

async function renderSearch(q) {
	qInput.value = q;
	box.innerHTML = `
		<div class="sec-head"><h2>Results for "${esc(q)}"</h2><small id="resCount"></small></div>
		<div id="searchList">${loading()}</div>`;
	try {
		const data = await api("/search?q=" + encodeURIComponent(q) + "&limit=30");
		const count = document.getElementById("resCount");
		if (count) count.textContent = (data.total || 0) + " titles";
		document.getElementById("searchList").innerHTML = gridHTML(data.items);
	} catch (err) {
		document.getElementById("searchList").innerHTML = emptyState("Search did not work", err.message);
	}
}

async function renderLibrary() {
	box.innerHTML = `
		<div class="sec-head"><h2>My library</h2><small id="libCount">Saved titles</small></div>
		<div id="libList">${loading("list")}</div>`;
	try {
		const data = await api("/library");
		const list = document.getElementById("libList");
		if (!data.items || !data.items.length) {
			list.innerHTML = emptyState("Your library is empty", "Open a manga and press Add to library.");
			return;
		}
		document.getElementById("libCount").textContent = data.items.length + " titles";
		list.innerHTML = `<div class="rows">${data.items
			.map(
				(item) => `<div class="row" data-id="${esc(item.mangaId)}" role="button" tabindex="0">
					<span class="ri">${item.cover ? `<img src="${esc(item.cover)}" alt="" loading="lazy">` : ""}</span>
					<span class="rt"><b>${esc(item.title)}</b><small>${esc(item.author || "Manga")} · ${esc(item.status || "reading")}</small></span>
					<span class="rm"><button class="icon-btn" data-remove="${esc(item.mangaId)}" aria-label="Remove ${esc(item.title)}"><svg viewBox="0 0 24 24"><path d="M6 7h12M9 7V5h6v2M7 7l1 13h8l1-13"/></svg></button></span>
				</div>`
			)
			.join("")}</div>`;
	} catch (err) {
		document.getElementById("libList").innerHTML = emptyState("Could not load the library", err.message);
	}
}

async function renderTitle(id) {
	box.innerHTML = `<a class="back" href="#/latest">Back</a>${loading("list")}`;
	let manga;
	try {
		manga = await api("/title/" + encodeURIComponent(id));
	} catch (err) {
		box.innerHTML = `<a class="back" href="#/">Back</a>${emptyState("Could not open this title", err.message)}`;
		return;
	}
	const chips = [
		`<span class="chip acc">${esc(manga.status || "unknown")}</span>`,
		manga.year ? `<span class="chip">${esc(manga.year)}</span>` : "",
		...(manga.tags || []).map((t) => `<span class="chip">${esc(t)}</span>`),
	].join("");
	box.innerHTML = `
		<a class="back" href="#/latest">Back</a>
		<section class="detail">
			<div class="cover">${manga.coverLarge || manga.cover ? `<img src="${esc(manga.coverLarge || manga.cover)}" alt="${esc(manga.title)} cover">` : ""}</div>
			<div style="min-width:0">
				<h1>${esc(manga.title)}</h1>
				<div class="by">${esc(manga.author || "Unknown author")}${manga.artist && manga.artist !== manga.author ? " · Art: " + esc(manga.artist) : ""}</div>
				<div class="chips">${chips}</div>
				<p class="desc" id="desc">${esc(manga.description || "No description.")}</p>
				<div class="acts">
					<button class="btn primary" id="startRead"><svg viewBox="0 0 24 24"><path d="M7 4l12 8-12 8z"/></svg>Start reading</button>
					<button class="btn" id="addLib"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>Add to library</button>
				</div>
			</div>
		</section>
		<div class="sec-head"><h2>Chapters</h2><small id="chCount">Loading...</small></div>
		<div class="chapters"><div class="ch-list" id="chList"><div class="msg">Loading...</div></div></div>`;

	document.getElementById("addLib").onclick = async () => {
		try {
			await fetch(API + "/library", {
				method: "POST",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({
					mangaId: manga.id,
					title: manga.title,
					cover: manga.cover,
					author: manga.author,
				}),
			});
			toast("Added to your library");
		} catch (err) {
			toast("Could not save it: " + err.message);
		}
	};

	let chapters = [];
	try {
		const data = await api("/title/" + encodeURIComponent(id) + "/chapters");
		chapters = data.chapters || [];
	} catch (err) {
		document.getElementById("chList").innerHTML = emptyState("Could not load chapters", err.message);
		return;
	}
	const countEl = document.getElementById("chCount");
	if (countEl) countEl.textContent = chapters.length + " chapters";
	const startBtn = document.getElementById("startRead");
	startBtn.disabled = !chapters.length;
	startBtn.onclick = () => chapters.length && goRead(chapters[0], manga.id);
	if (!chapters.length) {
		// A few titles are published only by partners, so MangaDex has no pages for them.
		document.getElementById("chList").innerHTML = `<div class="msg"><b>No chapters here</b>This title opens on MangaDex only.<br><br><a class="btn" href="https://mangadex.org/title/${encodeURIComponent(manga.id)}" target="_blank" rel="noopener">Open on MangaDex</a></div>`;
		return;
	}
	document.getElementById("chList").innerHTML = chapters
		.map(
			(c) => `<div class="ch" data-ch="${esc(c.id)}" data-n="${esc(c.number)}" role="button" tabindex="0">
				<b>Chapter ${esc(c.number || "?")}</b>
				<span>${esc(c.title || "")}${c.pages ? " · " + c.pages + " pages" : ""}${c.group ? " · " + esc(c.group) : ""}${c.external ? " · official site" : ""}</span>
				<span class="go">Read</span>
			</div>`
		)
		.join("");
	document.querySelectorAll("#chList .ch").forEach((row) => {
		row.onclick = () => goRead({ id: row.dataset.ch, number: row.dataset.n }, manga.id);
	});
}

function goRead(chapter, mangaId) {
	location.hash = `#/read/${chapter.id}?title=${encodeURIComponent(mangaId)}&n=${encodeURIComponent(chapter.number || "")}`;
}

async function renderReader(chapterId, params) {
	box.innerHTML = `
		<div class="reader">
			<div class="read-bar">
				<button class="btn" id="readBack"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>Back</button>
				<b>Chapter ${esc(params.get("n") || "")}</b>
				<span class="pages" id="pageInfo">Loading pages...</span>
			</div>
			<div class="pages-stack" id="pagesStack"><div class="msg">Loading pages...</div></div>
			<div class="read-nav">
				<button class="btn" id="readTop">Back to top</button>
				<button class="btn" id="readTitle">Title page</button>
			</div>
		</div>`;
	const titleId = params.get("title");
	const goBack = () => (location.hash = titleId ? "#/title/" + titleId : "#/latest");
	document.getElementById("readBack").onclick = goBack;
	document.getElementById("readTitle").onclick = goBack;
	document.getElementById("readTop").onclick = () => window.scrollTo({ top: 0, behavior: "smooth" });

	let pages = [];
	try {
		const data = await api("/chapter/" + encodeURIComponent(chapterId) + "/pages");
		pages = data.pages || [];
	} catch (err) {
		// Partner chapters, for example MangaPlus, are not on the MangaDex image server.
		document.getElementById("pagesStack").innerHTML = emptyState(
			"This chapter does not open here",
			"The publisher keeps it on its own site. Use the link below. (" + err.message + ")"
		);
		document.getElementById("readTitle").insertAdjacentHTML(
			"afterend",
			`<a class="btn" href="https://mangadex.org/chapter/${encodeURIComponent(chapterId)}" target="_blank" rel="noopener">Open on MangaDex</a>`
		);
		return;
	}
	if (!pages.length) {
		document.getElementById("pagesStack").innerHTML = emptyState("This chapter has no pages", "Try another chapter.");
		return;
	}
	document.getElementById("pageInfo").textContent = pages.length + " pages";
	document.getElementById("pagesStack").innerHTML = pages
		.map((url, i) => `<img src="${esc(url)}" alt="Page ${i + 1}" loading="lazy">`)
		.join("");
	window.scrollTo({ top: 0 });
}

/* ---------- router ---------- */

function setNav(route) {
	document.querySelectorAll("#nav button").forEach((b) => {
		const key = b.dataset.route;
		const on = key === route || (route === "search" && key === "home");
		b.classList.toggle("on", on);
	});
}

async function route() {
	const hash = location.hash.replace(/^#/, "") || "/";
	const [pathPart, queryPart] = hash.split("?");
	const params = new URLSearchParams(queryPart || "");
	const parts = pathPart.split("/").filter(Boolean);
	const head = parts[0] || "home";
	setNav(head);
	try {
		if (head === "home") await renderHome();
		else if (head === "latest") await renderLatest();
		else if (head === "popular") await renderPopular();
		else if (head === "search") await renderSearch(params.get("q") || "");
		else if (head === "library") await renderLibrary();
		else if (head === "title") await renderTitle(parts[1]);
		else if (head === "read") await renderReader(parts[1], params);
		else await renderHome();
	} catch (err) {
		box.innerHTML = emptyState("Something went wrong", err.message);
	}
}

/* ---------- clicks and keys ---------- */

document.getElementById("nav").addEventListener("click", (event) => {
	const btn = event.target.closest("button[data-route]");
	if (!btn) return;
	location.hash = "#/" + (btn.dataset.route === "home" ? "" : btn.dataset.route);
});

box.addEventListener("click", async (event) => {
	const remove = event.target.closest("[data-remove]");
	if (remove) {
		event.stopPropagation();
		const id = remove.dataset.remove;
		try {
			await fetch(API + "/library/" + encodeURIComponent(id), { method: "DELETE" });
			toast("Removed from your library");
			renderLibrary();
		} catch (err) {
			toast("Could not remove it: " + err.message);
		}
		return;
	}
	const routeBtn = event.target.closest("[data-route]");
	if (routeBtn) {
		location.hash = "#/" + routeBtn.dataset.route;
		return;
	}
	const card = event.target.closest(".card, .row");
	if (card && card.dataset.id) location.hash = "#/title/" + encodeURIComponent(card.dataset.id);
});

box.addEventListener("keydown", (event) => {
	if (event.key !== "Enter") return;
	const card = event.target.closest(".card, .row, .ch");
	if (card) card.click();
});

document.getElementById("searchForm").addEventListener("submit", (event) => {
	event.preventDefault();
	const q = qInput.value.trim();
	if (!q) return;
	location.hash = "#/search?q=" + encodeURIComponent(q);
});

api("/status")
	.then((data) => {
		document.getElementById("storeDot").classList.add("on");
		document.getElementById("storeTxt").textContent =
			data.store === "mongodb" ? "Library in MongoDB" : "Library saved on the server";
	})
	.catch(() => {
		document.getElementById("storeTxt").textContent = "Server is not ready";
	});

window.addEventListener("hashchange", route);
route();
