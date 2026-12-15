/* My Browser Playground: a small HTML, CSS and JS editor with a live preview. */

(function () {
	"use strict";

	/* Dark page background only when the page is opened on its own.
	   Inside My Browser the page is clear, so the forest shows through. */
	if (window.top === window) document.documentElement.classList.add("solo");

	var KEY = "fern.playground.v1";
	var STARTER = {
		html: '<div class="card">\n' +
			'  <h1>Hello, forest</h1>\n' +
			'  <p>Edit the code on the left. The preview updates by itself.</p>\n' +
			'  <button id="go">Click me</button>\n' +
			'  <p class="out" id="out">Clicks: 0</p>\n' +
			'</div>',
		css: 'body {\n' +
			'  margin: 0;\n' +
			'  min-height: 100vh;\n' +
			'  display: grid;\n' +
			'  place-items: center;\n' +
			'  font-family: system-ui, sans-serif;\n' +
			'  background: linear-gradient(160deg, #0a2118, #14463a);\n' +
			'  color: #eaf7f0;\n' +
			'}\n' +
			'.card {\n' +
			'  padding: 28px 30px;\n' +
			'  border-radius: 18px;\n' +
			'  background: rgba(255, 255, 255, 0.08);\n' +
			'  border: 1px solid rgba(255, 255, 255, 0.16);\n' +
			'  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.35);\n' +
			'  text-align: center;\n' +
			'}\n' +
			'h1 { margin: 0 0 8px; font-size: 26px; }\n' +
			'p { margin: 0 0 16px; color: rgba(234, 247, 240, 0.7); }\n' +
			'button {\n' +
			'  padding: 10px 18px;\n' +
			'  border: 0;\n' +
			'  border-radius: 10px;\n' +
			'  background: linear-gradient(135deg, #b6f26b, #3fd0b4);\n' +
			'  color: #052012;\n' +
			'  font-weight: 700;\n' +
			'  cursor: pointer;\n' +
			'}\n' +
			'.out { margin: 14px 0 0; color: #b6f26b; }',
		js: 'let clicks = 0;\n' +
			'const out = document.getElementById("out");\n' +
			'document.getElementById("go").addEventListener("click", () => {\n' +
			'  clicks++;\n' +
			'  out.textContent = "Clicks: " + clicks;\n' +
			'});'
	};
	var LANGS = ["html", "css", "js"];
	var LABEL = { html: "HTML", css: "CSS", js: "JS" };

	var code = document.getElementById("code");
	var gutter = document.getElementById("gutter");
	var view = document.getElementById("view");
	var tabs = Array.prototype.slice.call(document.querySelectorAll(".tab"));
	var btnRun = document.getElementById("btnRun");
	var btnReset = document.getElementById("btnReset");
	var btnCopy = document.getElementById("btnCopy");
	var btnOpen = document.getElementById("btnOpen");

	var state = load();
	var lang = "html";
	var timer = 0;

	function load() {
		try {
			var raw = JSON.parse(localStorage.getItem(KEY) || "null");
			if (raw && typeof raw === "object") {
				var out = {};
				LANGS.forEach(function (l) {
					out[l] = typeof raw[l] === "string" ? raw[l] : STARTER[l];
				});
				return out;
			}
		} catch (e) {}
		return { html: STARTER.html, css: STARTER.css, js: STARTER.js };
	}

	function save() {
		try {
			localStorage.setItem(KEY, JSON.stringify(state));
		} catch (e) {}
	}

	function buildDoc() {
		var css = state.css.trim() ? "<style>\n" + state.css + "\n</style>\n" : "";
		var js = state.js.trim() ? "<script>\n" + state.js.replace(/<\/script/gi, "<\\/script") + "\n<" + "/script>\n" : "";
		return (
			"<!DOCTYPE html>\n<html>\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n" +
			css +
			"</head>\n<body>\n" +
			state.html +
			"\n" +
			js +
			"</body>\n</html>"
		);
	}

	function paintGutter() {
		var lines = code.value.split("\n").length;
		var out = "";
		for (var i = 1; i <= lines; i++) out += i + (i < lines ? "\n" : "");
		gutter.textContent = out;
		gutter.scrollTop = code.scrollTop;
	}

	function show(l) {
		if (LANGS.indexOf(l) < 0) return;
		lang = l;
		tabs.forEach(function (t) {
			var on = t.dataset.lang === l;
			t.classList.toggle("on", on);
			t.setAttribute("aria-selected", on ? "true" : "false");
		});
		code.value = state[l];
		code.setAttribute("aria-label", LABEL[l] + " code");
		code.scrollTop = 0;
		code.scrollLeft = 0;
		paintGutter();
	}

	function run() {
		clearTimeout(timer);
		view.srcdoc = buildDoc();
	}

	function queueRun() {
		clearTimeout(timer);
		timer = setTimeout(run, 650);
	}

	code.addEventListener("input", function () {
		state[lang] = code.value;
		save();
		paintGutter();
		queueRun();
	});

	code.addEventListener("scroll", function () {
		gutter.scrollTop = code.scrollTop;
	});

	/* Tab adds two spaces instead of moving the focus. */
	code.addEventListener("keydown", function (e) {
		if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
			e.preventDefault();
			run();
			return;
		}
		if (e.key === "Tab" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
			e.preventDefault();
			var s = code.selectionStart, en = code.selectionEnd;
			code.setRangeText("  ", s, en, "end");
			state[lang] = code.value;
			save();
			paintGutter();
			queueRun();
		}
	});

	tabs.forEach(function (t) {
		t.addEventListener("click", function () {
			show(t.dataset.lang);
		});
	});

	btnRun.addEventListener("click", run);

	btnReset.addEventListener("click", function () {
		state = { html: STARTER.html, css: STARTER.css, js: STARTER.js };
		save();
		show(lang);
		run();
		flash(btnReset, "Reset");
	});

	btnCopy.addEventListener("click", function () {
		var text = buildDoc();
		var done = function () {
			flash(btnCopy, "Copied");
		};
		if (navigator.clipboard && navigator.clipboard.writeText) {
			navigator.clipboard.writeText(text).then(done, function () {
				fallbackCopy(text) && done();
			});
		} else if (fallbackCopy(text)) {
			done();
		}
	});

	btnOpen.addEventListener("click", function () {
		var url = URL.createObjectURL(new Blob([buildDoc()], { type: "text/html" }));
		window.open(url, "_blank", "noopener");
		setTimeout(function () {
			URL.revokeObjectURL(url);
		}, 60000);
	});

	function fallbackCopy(text) {
		try {
			var ta = document.createElement("textarea");
			ta.value = text;
			ta.style.cssText = "position:fixed;left:-999px;top:0;opacity:0";
			document.body.appendChild(ta);
			ta.select();
			var ok = document.execCommand("copy");
			ta.remove();
			return ok;
		} catch (e) {
			return false;
		}
	}

	function flash(btn, text) {
		if (!btn.dataset.label) btn.dataset.label = btn.textContent;
		btn.textContent = text;
		clearTimeout(btn._ft);
		btn._ft = setTimeout(function () {
			btn.textContent = btn.dataset.label;
		}, 1100);
	}

	window.addEventListener("keydown", function (e) {
		if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
			e.preventDefault();
			run();
		}
	});

	show("html");
	run();
})();
