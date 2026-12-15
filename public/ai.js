/* My Browser AI. Talks only to /api/ai, so the key stays on the server. */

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
let imageMode = false;
let filter = "";

for (const c of chats) if (!c.at) c.at = Date.now();

const esc = (s) =>
	String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const uid = () => "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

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
	const d = new Date(at);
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
		wrap.querySelector(".body").textContent = m.content;
		return wrap;
	}
	wrap.innerHTML = `<div class="who">AI</div><div class="body"></div>`;
	const body = wrap.querySelector(".body");
	if (m.image) {
		const img = document.createElement("img");
		img.alt = m.prompt || "Generated image";
		img.src = m.image;
		body.appendChild(img);
		const note = document.createElement("div");
		note.className = "img-note";
		note.textContent = "Made from: " + (m.prompt || "");
		body.appendChild(note);
	} else {
		body.innerHTML = markdown(m.content);
	}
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

/* ---------------- sending ---------------- */

function pickModel() {
	return modelSel.value || "openai/gpt-5.4-nano";
}

function touch(chat) {
	chat.at = Date.now();
	if (chat.title === "New Chat" && chat.messages[0]) {
		chat.title = String(chat.messages[0].content || "New image").slice(0, 52);
	}
}

async function send(text) {
	const prompt = text.trim();
	if (!prompt || streaming) return;
	let chat = currentChat();
	if (!chat) {
		newChat();
		chat = currentChat();
	}
	chat.messages.push({ role: "user", content: prompt });
	touch(chat);
	save();
	renderList();
	renderMsgs();

	if (imageMode) {
		toggleImageMode(false);
		chat.messages.push({ role: "assistant", image: "", prompt, loading: true });
		const msg = chat.messages[chat.messages.length - 1];
		const holder = document.createElement("div");
		holder.className = "msg bot";
		holder.innerHTML = '<div class="who">AI</div><div class="body"><p class="img-note">Making the image…</p></div>';
		const body = holder.querySelector(".body");
		msgsEl.appendChild(holder);
		scrollDown();
		const url = `/api/ai/image?prompt=${encodeURIComponent(prompt)}&width=1024&height=1024&seed=${Math.floor(Math.random() * 1e9)}`;
		await new Promise((resolve) => {
			const probe = new Image();
			probe.onload = () => {
				msg.image = url;
				delete msg.loading;
				holder.replaceWith(bubble(msg));
				scrollDown();
				resolve();
			};
			probe.onerror = () => {
				chat.messages.pop();
				body.innerHTML = '<p class="err">The image did not load. Try again later.</p>';
				resolve();
			};
			probe.src = url;
		});
		save();
		return;
	}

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
		const res = await fetch("/api/ai/chat", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({
				model: pickModel(),
				messages: chat.messages.filter((m) => !m.image).map((m) => ({ role: m.role, content: m.content })),
			}),
			signal: abort.signal,
		});
		if (!res.ok || !res.body) {
			const data = await res.json().catch(() => ({}));
			throw new Error(data.error || "The AI did not answer.");
		}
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
					const delta = json.choices?.[0]?.delta?.content || json.choices?.[0]?.message?.content || "";
					if (delta) {
						answer += delta;
						body.innerHTML = markdown(answer) + '<span class="typing"></span>';
						scrollDown();
					}
				} catch {}
			}
		}
		if (!answer.trim()) answer = "No answer came back. Try again.";
		body.innerHTML = markdown(answer);
		chat.messages.push({ role: "assistant", content: answer });
		touch(chat);
		save();
	} catch (err) {
		const msg = err.name === "AbortError" ? answer || "Stopped." : err.message || "Something went wrong.";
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

function toggleImageMode(on) {
	imageMode = on;
	imgBtn.classList.toggle("on", on);
	input.placeholder = on ? "Describe an image…" : "How does GPS work?";
	if (on) input.focus();
}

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

imgBtn.onclick = () => toggleImageMode(!imageMode);

document.querySelectorAll(".chip").forEach((chip) => {
	chip.onclick = () => send(chip.dataset.p || chip.textContent || "");
});

modelSel.onchange = () => {
	store.write("ai.model", modelSel.value);
	$("#uModel").textContent = shortModel(modelSel.value);
};

function shortModel(id) {
	const part = String(id || "").split("/").pop();
	return part.length > 14 ? part.slice(0, 13) + "…" : part;
}

async function boot() {
	try {
		const status = await fetch("/api/ai/status").then((r) => r.json());
		const badge = $("#keyBadge");
		badge.textContent = status.key ? "READY" : "NO KEY";
		badge.classList.toggle("off", !status.key);
		$("#uFoot").textContent = status.key ? "Key on server · text and images" : "Key missing on server";
	} catch {
		$("#uFoot").textContent = "Server not reachable";
	}
	try {
		const data = await fetch("/api/ai/models").then((r) => r.json());
		const models = data.models || [];
		modelSel.innerHTML = "";
		const wanted = store.read("ai.model", "openai/gpt-5.4-nano");
		for (const m of models) {
			const opt = document.createElement("option");
			opt.value = m.id;
			opt.textContent = m.title;
			modelSel.appendChild(opt);
		}
		if (!models.length) modelSel.innerHTML = '<option value="openai/gpt-5.4-nano">GPT-5.4 Nano</option>';
		modelSel.value = models.some((m) => m.id === wanted) ? wanted : modelSel.options[0].value;
	} catch {
		modelSel.innerHTML = '<option value="openai/gpt-5.4-nano">GPT-5.4 Nano</option>';
	}
	$("#uModel").textContent = shortModel(modelSel.value);
	if (!chats.length) newChat();
	else {
		if (!currentChat()) currentId = chats[0].id;
		renderList();
		renderMsgs();
	}
	input.focus();
}

boot();
