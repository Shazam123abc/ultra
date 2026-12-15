/* AI page. Talks only to /api/ai, so the Pollinations key stays on the server. */

const $ = (s, r = document) => r.querySelector(s);
const msgs = $("#msgs");
const input = $("#input");
const form = $("#form");
const sendBtn = $("#send");
const listBox = $("#list");
const modelSel = $("#model");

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

/* ---------------- small markdown ---------------- */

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
		const blocks = part.split(/\n{2,}/);
		for (const block of blocks) {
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

/* ---------------- rendering ---------------- */

function renderList() {
	listBox.innerHTML = "";
	chats.forEach((chat) => {
		const btn = document.createElement("button");
		btn.className = "chat" + (chat.id === currentId ? " on" : "");
		btn.innerHTML = `<span></span><em title="Delete">×</em>`;
		btn.querySelector("span").textContent = chat.title || "New chat";
		btn.onclick = (e) => {
			if (e.target.closest("em")) {
				chats = chats.filter((c) => c.id !== chat.id);
				if (currentId === chat.id) currentId = chats[0]?.id || "";
				save();
				renderList();
				renderMsgs();
				return;
			}
			currentId = chat.id;
			save();
			renderList();
			renderMsgs();
		};
		listBox.appendChild(btn);
	});
}

function bubble(role, content) {
	const wrap = document.createElement("div");
	wrap.className = "msg " + (role === "user" ? "user" : "bot");
	wrap.innerHTML = `<div class="who">${role === "user" ? "You" : "AI"}</div><div class="body"></div>`;
	const body = wrap.querySelector(".body");
	if (role === "user") body.textContent = content;
	else body.innerHTML = markdown(content);
	return wrap;
}

function renderMsgs() {
	msgs.innerHTML = "";
	const chat = currentChat();
	if (!chat || !chat.messages.length) {
		const p = document.createElement("p");
		p.className = "empty";
		p.textContent = "Ask a question. Your chats stay on this device.";
		msgs.appendChild(p);
		return;
	}
	chat.messages.forEach((m) => msgs.appendChild(bubble(m.role, m.content)));
	scrollDown();
}

function scrollDown() {
	msgs.scrollTop = msgs.scrollHeight;
}

function startChat() {
	const chat = { id: uid(), title: "New chat", messages: [] };
	chats.unshift(chat);
	currentId = chat.id;
	save();
	renderList();
	renderMsgs();
	input.focus();
}

/* ---------------- sending ---------------- */

function pickModel() {
	return modelSel.value || "openai/gpt-5.4-nano";
}

async function send(text) {
	if (!text.trim() || streaming) return;
	let chat = currentChat();
	if (!chat) {
		startChat();
		chat = currentChat();
	}
	chat.messages.push({ role: "user", content: text.trim() });
	if (chat.title === "New chat") chat.title = text.trim().slice(0, 48);
	save();
	renderList();
	renderMsgs();

	const holder = bubble("assistant", "");
	const body = holder.querySelector(".body");
	body.innerHTML = '<span class="typing"></span>';
	msgs.appendChild(holder);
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
				messages: chat.messages.map((m) => ({ role: m.role, content: m.content })),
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
		scrollDown();
	}
}

/* ---------------- image ---------------- */

function makeImage(prompt, size) {
	const out = $("#imgOut");
	if (!prompt.trim()) return;
	const [w, h] = size.split("x").map(Number);
	out.innerHTML = '<p class="empty">Making the image…</p>';
	const img = new Image();
	img.alt = prompt;
	img.onload = () => {
		out.innerHTML = "";
		out.appendChild(img);
	};
	img.onerror = () => {
		out.innerHTML = '<p class="empty err">The image did not load. An API key is needed for images.</p>';
	};
	img.src = `/api/ai/image?prompt=${encodeURIComponent(prompt)}&width=${w}&height=${h}&seed=${Math.floor(Math.random() * 1e9)}`;
}

/* ---------------- wiring ---------------- */

function autoGrow() {
	input.style.height = "auto";
	input.style.height = Math.min(input.scrollHeight, 180) + "px";
}

$("#newChat").onclick = startChat;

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

document.querySelectorAll(".tab").forEach((tab) => {
	tab.onclick = () => {
		document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("on", t === tab));
		$("#chatPane").hidden = tab.dataset.tab !== "chat";
		$("#imagePane").hidden = tab.dataset.tab !== "image";
	};
});

$("#imgForm").onsubmit = (e) => {
	e.preventDefault();
	makeImage($("#imgPrompt").value, $("#imgSize").value);
};

modelSel.onchange = () => store.write("ai.model", modelSel.value);

async function boot() {
	try {
		const status = await fetch("/api/ai/status").then((r) => r.json());
		$("#keyState").textContent = status.key ? "API key on the server" : "No API key yet";
	} catch {
		$("#keyState").textContent = "";
	}
	try {
		const data = await fetch("/api/ai/models").then((r) => r.json());
		const models = data.models || [];
		modelSel.innerHTML = "";
		const wanted = store.read("ai.model", "openai/gpt-5.4-nano");
		models.forEach((m) => {
			const opt = document.createElement("option");
			opt.value = m.id;
			opt.textContent = m.title;
			modelSel.appendChild(opt);
		});
		if (!models.length) {
			const opt = document.createElement("option");
			opt.value = "openai/gpt-5.4-nano";
			opt.textContent = "GPT-5.4 Nano";
			modelSel.appendChild(opt);
		}
		modelSel.value = models.some((m) => m.id === wanted) ? wanted : modelSel.options[0].value;
	} catch {
		modelSel.innerHTML = '<option value="openai/gpt-5.4-nano">GPT-5.4 Nano</option>';
	}
	if (!chats.length) startChat();
	renderList();
	renderMsgs();
	input.focus();
}

boot();
