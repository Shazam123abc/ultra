/* My Browser AI. Talks to the AI relay in relay/server.js.
   The relay holds the API key, so no key is in this page. */

/* ---------- config ---------- */
/* Relay address. Empty means this site's own server (/api/ai).
   For a relay on another host, paste its address here with no slash at the end,
   for example "https://my-relay.example.com". */
const RELAY_URL = "";
/* Name shown in the model box. The relay chooses the real model. */
const MODEL_LABEL = "Standard";
/* ---------- end config ---------- */

const WAKE_MSG = "AI is waking up, try again in a few seconds.";

/* Dark page background only when the page is opened on its own.
   Inside My Browser the page is clear, so the forest shows through. */
if (window.top === window) document.documentElement.classList.add("solo");

const $ = (s, r = document) => r.querySelector(s);
const msgsEl = $("#msgs");
const scrollEl = $("#scroll");
const heroEl = $("#hero");
const input = $("#input");
const form = $("#form");
const sendBtn = $("#send");
const listEl = $("#chats");
const searchEl = $("#chatSearch");
const titleEl = $("#chatTitle");
const modelSel = $("#model");
const imgBtn = $("#imgMode");

const store = {
	read(key, fallback) {
		try {
			const raw = localStorage.getItem(key);
			return raw ? JSON.parse(raw) : fallback;
		} catch {
			return fallback;
		}
	},
	write(key, value) {
		try {
			localStorage.setItem(key, JSON.stringify(value));
		} catch {}
	},
};

let chats = store.read("ai.chats", []);
let currentId = store.read("ai.current", "");
let streaming = false;
let abort = null;
let attachment = null;
let filter = "";
let screenStream = null;
let screenVideo = null;

for (const c of chats) if (!c.at) c.at = Date.now();

const esc = (s) =>
	String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const uid = () => "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

function relayBase() {
	const u = String(RELAY_URL || "").trim().replace(/\/+$/, "");
	return u || "/api/ai";
}

function relayReady() {
	const u = String(RELAY_URL || "").trim();
	if (!u) return true; // this site's own server
	return /^https?:\/\//i.test(u) && !/YOUR-RELAY/i.test(u);
}

/* The user's own OpenRouter key, saved from Settings > You and My Browser. */
function userKey() {
	try {
		return String(localStorage.getItem("fern.aiKey") || "").trim();
	} catch {
		return "";
	}
}

function chatHeaders() {
	const headers = { "Content-Type": "application/json" };
	const k = userKey();
	if (k) headers["x-user-key"] = k;
	return headers;
}

function currentChat() {
	return chats.find((c) => c.id === currentId) || null;
}

function save() {
	store.write("ai.chats", chats);
	store.write("ai.current", currentId);
}

/* ---------------- markdown-lite ---------------- */

function inline(text) {
	return esc(text)
		.replace(/`([^`]+)`/g, "<code>$1</code>")
		.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
		.replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>")
		.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
}

function markdown(text) {
	const parts = String(text || "").split(/```/);
	let out = "";
	parts.forEach((part, i) => {
		if (i % 2 === 1) {
			const code = part.replace(/^[\w-]*\n/, "");
			out += `<pre><code>${esc(code.replace(/\n$/, ""))}</code></pre>`;
			return;
		}
		for (const block of part.split(/\n{2,}/)) {
			const lines = block.split("\n").filter((l) => l.trim() !== "");
			if (!lines.length) continue;
			if (lines.every((l) => /^\s*[-*]\s+/.test(l))) {
				out += "<ul>" + lines.map((l) => `<li>${inline(l.replace(/^\s*[-*]\s+/, ""))}</li>`).join("") + "</ul>";
			} else if (lines.every((l) => /^\s*\d+[.)]\s+/.test(l))) {
				out += "<ol>" + lines.map((l) => `<li>${inline(l.replace(/^\s*\d+[.)]\s+/, ""))}</li>`).join("") + "</ol>";
			} else {
				out += `<p>${lines.map(inline).join("<br>")}</p>`;
			}
		}
	});
	return out || "<p></p>";
}

/* ---------------- sidebar ---------------- */

function groupOf(at) {
	const now = new Date();
	const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
	if (at >= startToday) return "Today";
	if (at >= startToday - 86400000) return "Yesterday";
	return "Earlier";
}

function renderList() {
	listEl.innerHTML = "";
	const q = filter.trim().toLowerCase();
	const sorted = chats.slice().sort((a, b) => (b.at || 0) - (a.at || 0));
	const shown = sorted.filter((c) => !q || (c.title || "").toLowerCase().includes(q));
	if (!shown.length) {
		listEl.innerHTML = `<div class="none">${q ? "No chats match." : "No chats yet."}</div>`;
	}
	let group = "";
	for (const chat of shown) {
		const g = groupOf(chat.at || Date.now());
		if (g !== group) {
			group = g;
			const label = document.createElement("div");
			label.className = "group";
			label.textContent = g;
			listEl.appendChild(label);
		}
		const btn = document.createElement("button");
		btn.className = "chat" + (chat.id === currentId ? " on" : "");
		btn.innerHTML = `<i class="dot"></i><span></span>`;
		btn.querySelector("span").textContent = chat.title || "New Chat";
		btn.onclick = () => {
			currentId = chat.id;
			save();
			renderList();
			renderMsgs();
		};
		listEl.appendChild(btn);
	}
	$("#uChats").textContent = String(chats.length);
}

/* ---------------- chat ---------------- */

function bubble(m) {
	const wrap = document.createElement("div");
	wrap.className = "msg " + (m.role === "user" ? "user" : "bot");
	if (m.role === "user") {
		wrap.innerHTML = `<div class="body"></div>`;
		const text = m.content || (m.image ? "Image" : "");
		wrap.querySelector(".body").textContent = text;
		if (m.image) {
			const tag = document.createElement("div");
			tag.className = "img-note";
			tag.textContent = m.screen ? "Screen picture sent" : "Image attached";
			wrap.querySelector(".body").appendChild(tag);
		}
		return wrap;
	}
	wrap.innerHTML = `<div class="who">AI</div><div class="body"></div>`;
	wrap.querySelector(".body").innerHTML = markdown(m.content);
	return wrap;
}

function renderMsgs() {
	const chat = currentChat();
	const has = !!(chat && chat.messages.length);
	heroEl.hidden = has;
	titleEl.textContent = (chat && chat.title) || "New Chat";
	msgsEl.innerHTML = "";
	if (chat) chat.messages.forEach((m) => msgsEl.appendChild(bubble(m)));
	scrollEl.scrollTop = scrollEl.scrollHeight;
}

function scrollDown() {
	scrollEl.scrollTop = scrollEl.scrollHeight;
}

function newChat() {
	const chat = { id: uid(), title: "New Chat", messages: [], at: Date.now() };
	chats.unshift(chat);
	currentId = chat.id;
	save();
	renderList();
	renderMsgs();
	input.focus();
}

function deleteChat() {
	const chat = currentChat();
	if (!chat) return;
	if (chat.messages.length && !confirm("Delete this chat?")) return;
	chats = chats.filter((c) => c.id !== chat.id);
	currentId = chats[0]?.id || "";
	if (!currentId) {
		newChat();
		return;
	}
	save();
	renderList();
	renderMsgs();
}

/* ---------------- images attached to a question ---------------- */

function attachFile(file) {
	if (!file || !/^image\//.test(file.type)) return;
	if (file.size > 8 * 1024 * 1024) {
		note("That image is too big. Use one under 8 MB.");
		return;
	}
	const reader = new FileReader();
	reader.onload = () => {
		attachment = { name: file.name || "image", dataUrl: String(reader.result || "") };
		imgBtn.classList.add("on");
		input.placeholder = "Image attached — ask about it…";
		input.focus();
	};
	reader.onerror = () => note("Could not read that image.");
	reader.readAsDataURL(file);
}

function clearAttachment() {
	attachment = null;
	imgBtn.classList.remove("on");
	input.placeholder = "How does GPS work?";
}

/* ---------------- screen sharing ---------------- */

const screenBox = $("#screenBox");
const screenBtn = $("#screenShare");
const screenToggle = $("#screenToggle");
const screenText = $("#screenText");

function paintScreen(on) {
	screenToggle.textContent = on ? "Stop sharing" : "Share screen";
	screenToggle.classList.toggle("stop", on);
	screenText.innerHTML = on
		? '<span class="sb-dot"></span>Sharing your screen. Each question sends a picture.'
		: "Ask a question and I will look at a picture of your screen.";
	screenBtn.classList.toggle("on", on);
}

async function startShare() {
	if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
		note("This browser cannot share the screen.");
		return;
	}
	try {
		const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 4 }, audio: false });
		screenStream = stream;
		if (!screenVideo) {
			screenVideo = document.createElement("video");
			screenVideo.muted = true;
			screenVideo.playsInline = true;
			screenVideo.style.cssText = "position:fixed;width:1px;height:1px;left:-10px;bottom:-10px;opacity:0;pointer-events:none";
			document.body.appendChild(screenVideo);
		}
		screenVideo.srcObject = stream;
		screenVideo.play().catch(() => {});
		const track = stream.getVideoTracks()[0];
		if (track) track.addEventListener("ended", stopShare);
		paintScreen(true);
	} catch (err) {
		if (err && err.name === "NotAllowedError") return; // the user closed the picker
		note("Could not start screen sharing.");
	}
}

function stopShare() {
	if (screenStream) {
		try {
			screenStream.getTracks().forEach((t) => t.stop());
		} catch {}
	}
	screenStream = null;
	if (screenVideo) screenVideo.srcObject = null;
	paintScreen(false);
}

function grabScreen() {
	if (!screenStream || !screenVideo || !screenVideo.videoWidth) return null;
	const maxW = 1280;
	const scale = Math.min(1, maxW / screenVideo.videoWidth);
	const w = Math.max(1, Math.round(screenVideo.videoWidth * scale));
	const h = Math.max(1, Math.round(screenVideo.videoHeight * scale));
	const canvas = document.createElement("canvas");
	canvas.width = w;
	canvas.height = h;
	const ctx = canvas.getContext("2d");
	if (!ctx) return null;
	ctx.drawImage(screenVideo, 0, 0, w, h);
	try {
		return canvas.toDataURL("image/jpeg", 0.82);
	} catch {
		return null;
	}
}

function note(text) {
	const chat = currentChat();
	if (!chat) return;
	const holder = document.createElement("div");
	holder.className = "msg bot";
	holder.innerHTML = `<div class="who">AI</div><div class="body"></div>`;
	holder.querySelector(".body").innerHTML = `<p class="img-note">${esc(text)}</p>`;
	msgsEl.appendChild(holder);
	heroEl.hidden = true;
	scrollDown();
}

/* ---------------- relay call ---------------- */

function toApiMessages(messages) {
	const out = [];
	for (const m of messages) {
		if (m.image) {
			const parts = [];
			if (m.content) parts.push({ type: "text", text: m.content });
			parts.push({ type: "image_url", image_url: { url: m.image } });
			out.push({ role: m.role, content: parts });
		} else {
			out.push({ role: m.role, content: String(m.content || "") });
		}
	}
	return out.slice(-30);
}

let wakeTimer = null;

async function requestChat(apiMessages, userSignal) {
	if (!relayReady()) throw new Error("AI is not set up yet. Add your relay address in ai.js.");
	let lastProblem = "";

	for (let attempt = 0; attempt < 2; attempt++) {
		if (attempt) await new Promise((r) => setTimeout(r, 1500));
		if (userSignal.aborted) throw new DOMException("Stopped", "AbortError");

		const ctrl = new AbortController();
		const onStop = () => ctrl.abort();
		userSignal.addEventListener("abort", onStop, { once: true });
		let timedOut = false;
		const timer = setTimeout(() => {
			timedOut = true;
			ctrl.abort();
		}, 25_000);

		try {
			const res = await fetch(relayBase() + "/chat", {
				method: "POST",
				headers: chatHeaders(),
				body: JSON.stringify({ messages: apiMessages, stream: true }),
				signal: ctrl.signal,
			});
			clearTimeout(timer);
			if (res.ok && res.body) {
				userSignal.removeEventListener("abort", onStop);
				return res;
			}
			const data = await res.json().catch(() => ({}));
			if (res.status >= 500 || res.status === 408) {
				lastProblem = data.error || "";
				continue; // try again once
			}
			userSignal.removeEventListener("abort", onStop);
			throw new Error(data.error || "The AI did not answer.");
		} catch (err) {
			clearTimeout(timer);
			userSignal.removeEventListener("abort", onStop);
			if (userSignal.aborted) throw new DOMException("Stopped", "AbortError");
			if (err && err.message && !timedOut && err.name !== "AbortError" && err.name !== "TypeError") {
				// A clear answer from the relay (for example a rate limit): show it.
				throw err;
			}
			lastProblem = "";
		}
	}
	throw new Error(WAKE_MSG);
}

/* ---------------- sending ---------------- */

function touch(chat) {
	chat.at = Date.now();
	if (chat.title === "New Chat" && chat.messages[0]) {
		chat.title = String(chat.messages[0].content || (chat.messages[0].image ? "Image question" : "New chat")).slice(0, 52);
	}
}

async function send(text) {
	let prompt = text.trim();
	if (streaming) return;
	const shot = screenStream ? grabScreen() : null;
	if (!prompt && !attachment && !shot) return;
	if (!relayReady()) {
		note("AI is not set up yet. Add your relay address in ai.js.");
		return;
	}
	let chat = currentChat();
	if (!chat) {
		newChat();
		chat = currentChat();
	}

	const sent = { role: "user", content: prompt };
	if (attachment) {
		sent.image = attachment.dataUrl;
		if (!prompt) sent.content = "Describe this image.";
	} else if (shot) {
		sent.image = shot;
		sent.screen = true;
		if (!prompt) sent.content = "What is on my screen?";
	}
	chat.messages.push(sent);
	clearAttachment();
	touch(chat);
	save();
	renderList();
	renderMsgs();

	const holder = bubble({ role: "assistant", content: "" });
	const body = holder.querySelector(".body");
	body.innerHTML = '<span class="typing"></span>';
	msgsEl.appendChild(holder);
	heroEl.hidden = true;
	scrollDown();

	streaming = true;
	sendBtn.disabled = true;
	abort = new AbortController();
	let answer = "";

	try {
		const res = await requestChat(toApiMessages(chat.messages), abort.signal);
		const reader = res.body.getReader();
		const decoder = new TextDecoder();
		let buffer = "";
		while (true) {
			const { value, done } = await reader.read();
			if (done) break;
			buffer += decoder.decode(value, { stream: true });
			const lines = buffer.split("\n");
			buffer = lines.pop() || "";
			for (const line of lines) {
				const trimmed = line.trim();
				if (!trimmed.startsWith("data:")) continue;
				const payload = trimmed.slice(5).trim();
				if (!payload || payload === "[DONE]") continue;
				try {
					const json = JSON.parse(payload);
					if (json.error) throw new Error(json.error.message || "The AI did not answer.");
					const delta = json.choices?.[0]?.delta?.content || json.choices?.[0]?.message?.content || "";
					if (delta) {
						answer += delta;
						body.innerHTML = markdown(answer) + '<span class="typing"></span>';
						scrollDown();
					}
				} catch (inner) {
					if (inner && inner.message && /rate|busy|error/i.test(inner.message)) throw inner;
				}
			}
		}
		if (!answer.trim()) answer = "No answer came back. Try again.";
		body.innerHTML = markdown(answer);
		chat.messages.push({ role: "assistant", content: answer });
		touch(chat);
		save();
	} catch (err) {
		const stopped = err.name === "AbortError" || err.name === "Stopped";
		const msg = stopped ? answer || "Stopped." : err.message || WAKE_MSG;
		body.innerHTML = answer ? markdown(answer) : `<p class="err">${esc(msg)}</p>`;
		if (answer) chat.messages.push({ role: "assistant", content: answer });
		save();
	} finally {
		streaming = false;
		sendBtn.disabled = false;
		abort = null;
		renderList();
		scrollDown();
	}
}

/* ---------------- wiring ---------------- */

function autoGrow() {
	input.style.height = "auto";
	input.style.height = Math.min(input.scrollHeight, 160) + "px";
}

$("#newChat").onclick = newChat;
$("#delChat").onclick = deleteChat;

$("#collapse").onclick = () => {
	$("#app").classList.add("collapsed");
	$("#expand").hidden = false;
};
$("#expand").onclick = () => {
	$("#app").classList.remove("collapsed");
	$("#expand").hidden = true;
};

searchEl.oninput = () => {
	filter = searchEl.value;
	renderList();
};

form.onsubmit = (e) => {
	e.preventDefault();
	const text = input.value;
	input.value = "";
	autoGrow();
	send(text);
};

input.onkeydown = (e) => {
	if (e.key === "Enter" && !e.shiftKey) {
		e.preventDefault();
		form.requestSubmit();
	}
};
input.oninput = autoGrow;

input.addEventListener("paste", (e) => {
	const items = e.clipboardData?.items || [];
	for (const item of items) {
		if (item.kind === "file" && /^image\//.test(item.type)) {
			const file = item.getAsFile();
			if (file) {
				e.preventDefault();
				attachFile(file);
			}
			return;
		}
	}
});

imgBtn.title = "Attach an image";
imgBtn.setAttribute("aria-label", "Attach an image");
imgBtn.onclick = () => {
	const picker = document.createElement("input");
	picker.type = "file";
	picker.accept = "image/*";
	picker.onchange = () => picker.files && picker.files[0] && attachFile(picker.files[0]);
	picker.click();
};

screenBtn.onclick = (e) => {
	e.stopPropagation();
	screenBox.hidden = !screenBox.hidden;
};
$("#screenClose").onclick = () => {
	screenBox.hidden = true;
};
screenToggle.onclick = () => {
	if (screenStream) stopShare();
	else startShare();
};
document.addEventListener("click", (e) => {
	if (!screenBox.hidden && !screenBox.contains(e.target) && e.target !== screenBtn && !screenBtn.contains(e.target)) {
		screenBox.hidden = true;
	}
});

document.querySelectorAll(".chip").forEach((chip) => {
	chip.onclick = () => send(chip.dataset.p || chip.textContent || "");
});

/* The relay picks the model, so the box shows one fixed name. */
modelSel.innerHTML = "";
const onlyOpt = document.createElement("option");
onlyOpt.value = "default";
onlyOpt.textContent = MODEL_LABEL;
modelSel.appendChild(onlyOpt);
$("#uModel").textContent = MODEL_LABEL;

async function checkRelay() {
	const badge = $("#keyBadge");
	const foot = $("#uFoot");
	if (!relayReady()) {
		badge.textContent = "OFFLINE";
		badge.classList.add("off");
		foot.textContent = "Add your relay address in ai.js";
		return;
	}
	const ctrl = new AbortController();
	const timer = setTimeout(() => ctrl.abort(), 15_000);
	try {
		const res = await fetch(relayBase() + "/health", { signal: ctrl.signal });
		const data = await res.json().catch(() => ({}));
		if (res.ok && data.ok && data.key === false && !userKey()) {
			badge.textContent = "OFFLINE";
			badge.classList.add("off");
			foot.textContent = "Add your own API key in Settings";
		} else if (res.ok && data.ok) {
			badge.textContent = "READY";
			badge.classList.remove("off");
			foot.textContent = userKey() ? "Connected with your key" : "Connected";
		} else throw new Error("bad health");
	} catch {
		badge.textContent = "OFFLINE";
		badge.classList.add("off");
		foot.textContent = "AI is waking up, try again in a few seconds";
	} finally {
		clearTimeout(timer);
	}
}

function boot() {
	checkRelay();
	setInterval(checkRelay, 60_000);
	if (!chats.length) newChat();
	else {
		if (!currentChat()) currentId = chats[0].id;
		renderList();
		renderMsgs();
	}
	input.focus();
}

boot();
