/* Wallpapers app: one custom wallpaper for each colour theme. */
(function () {
	"use strict";

	const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
	const WALLPAPERS = [
		{ id: "", name: "Default scene", sub: "Animated · follows your theme", file: "", dot: "" },
		{ id: "forest", name: "Fern Grove", sub: "Forest theme", file: "/wallpapers/forest.svg", dot: "#b6f26b" },
		{ id: "red", name: "Ember", sub: "Black & Red theme", file: "/wallpapers/red.svg", dot: "#ff5b5b" },
		{ id: "pink", name: "Sakura", sub: "Black & Pink theme", file: "/wallpapers/pink.svg", dot: "#ff8ad1" },
		{ id: "violet", name: "Violet Haze", sub: "Black & Violet theme", file: "/wallpapers/violet.svg", dot: "#c4a8ff" },
		{ id: "gold", name: "Golden Hour", sub: "Black & Gold theme", file: "/wallpapers/gold.svg", dot: "#ffd166" },
		{ id: "ice", name: "Glacier", sub: "Black & Blue theme", file: "/wallpapers/ice.svg", dot: "#6ad1ff" },
		{ id: "mono", name: "Noir", sub: "Black & White theme", file: "/wallpapers/mono.svg", dot: "#f4f4f5" },
	];

	const solo = window === window.top;
	document.documentElement.classList.toggle("solo", solo);
	if (solo) {
		/* On its own, use the saved theme and accent color too. */
		try {
			const th = localStorage.getItem("fern.theme");
			if (th && th !== "forest") document.documentElement.setAttribute("data-theme", th);
			const ACCS = {
				Forest: ["#b6f26b", "#3fd0b4"],
				"Black & Red": ["#ff5b5b", "#f43f5e"],
				"Black & Pink": ["#ff8ad1", "#ec4899"],
				"Black & Violet": ["#c4a8ff", "#8b5cf6"],
				"Black & Gold": ["#ffd166", "#f59e0b"],
				"Black & Blue": ["#6ad1ff", "#3b82f6"],
				"Black & White": ["#f4f4f5", "#a1a1aa"],
				"My Browser": ["#b6f26b", "#3fd0b4"],
				Red: ["#ff5b5b", "#f43f5e"],
				Ocean: ["#6ad1ff", "#3b82f6"],
				Violet: ["#c4a8ff", "#8b5cf6"],
				Rose: ["#ff9ac1", "#f43f5e"],
				Amber: ["#ffd166", "#f59e0b"],
			};
			const a = ACCS[localStorage.getItem("fern.acc") || ""];
			if (a) {
				const rgb = (x) => {
					const n = parseInt(x.slice(1), 16);
					return ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255);
				};
				const st = document.documentElement.style;
				st.setProperty("--acc", a[0]);
				st.setProperty("--acc2", a[1]);
				st.setProperty("--acc-rgb", rgb(a[0]));
				st.setProperty("--acc2-rgb", rgb(a[1]));
			}
		} catch (e) {}
	}

	const grid = document.getElementById("grid");
	const hint = document.getElementById("hint");
	const follow = document.getElementById("follow");
	const bg = document.getElementById("bg");

	const parentApi =
		!solo && window.parent && typeof window.parent.fernWpState === "function" ? window.parent : null;

	function state() {
		if (parentApi) {
			try {
				return parentApi.fernWpState();
			} catch (e) {
				/* use the stored values below */
			}
		}
		let wp = "";
		let auto = true;
		let theme = "forest";
		let custom = "";
		try {
			wp = localStorage.getItem("fern.wp") || "";
			auto = localStorage.getItem("fern.wpauto") !== "0";
			theme = localStorage.getItem("fern.theme") || "forest";
			custom = localStorage.getItem("fern.bg") || "";
		} catch (e) {}
		return { wp, auto, theme, custom };
	}

	function paintOwnBg(wp) {
		if (!solo) return;
		const w = WALLPAPERS.find((x) => x.id === wp);
		const url = wp && w && w.file ? w.file : wp === "custom" ? state().custom : "";
		document.documentElement.style.setProperty("--custom-bg", url ? 'url("' + url + '")' : "none");
	}

	function apply(id) {
		if (parentApi && typeof parentApi.fernApplyWallpaper === "function") {
			parentApi.fernApplyWallpaper(id);
		} else {
			try {
				if (id) {
					localStorage.setItem("fern.bg", "/wallpapers/" + id + ".svg");
					localStorage.setItem("fern.wp", id);
				} else {
					localStorage.removeItem("fern.bg");
					localStorage.removeItem("fern.wp");
				}
			} catch (e) {}
		}
		paintOwnBg(id);
		render();
	}

	function setAuto(on) {
		if (parentApi && typeof parentApi.fernSetWpAuto === "function") {
			parentApi.fernSetWpAuto(on);
		} else {
			try {
				localStorage.setItem("fern.wpauto", on ? "1" : "0");
			} catch (e) {}
			if (on) {
				const theme = state().theme;
				apply(theme && theme !== "forest" ? theme : "");
			}
		}
		render();
	}

	function card(wp, active) {
		const b = document.createElement("button");
		b.type = "button";
		b.className = "wp-card" + (active ? " on" : "");
		b.dataset.id = wp.id;
		b.setAttribute("aria-pressed", active ? "true" : "false");
		b.title = active ? wp.name + " is on" : "Set " + wp.name;

		const th = document.createElement("span");
		th.className = "thumb" + (wp.file ? "" : " scene");
		if (wp.file) th.style.backgroundImage = 'url("' + wp.file + '")';
		const ck = document.createElement("span");
		ck.className = "wp-check";
		ck.innerHTML = CHECK;
		th.appendChild(ck);
		b.appendChild(th);

		const meta = document.createElement("span");
		meta.className = "wp-meta";
		const dot = document.createElement("span");
		dot.className = "dot" + (wp.dot ? "" : " acc");
		if (wp.dot) {
			dot.style.background = wp.dot;
			dot.style.color = wp.dot;
		}
		const txt = document.createElement("span");
		txt.className = "txt";
		const name = document.createElement("b");
		name.textContent = wp.name;
		const sub = document.createElement("small");
		sub.textContent = wp.sub;
		txt.append(name, sub);
		meta.append(dot, txt);
		b.appendChild(meta);

		b.addEventListener("click", () => apply(wp.id));
		return b;
	}

	function render() {
		const st = state();
		const active = st.wp === "custom" ? "__custom__" : st.wp || "";
		grid.replaceChildren(...WALLPAPERS.map((wp) => card(wp, active === wp.id)));
		follow.setAttribute("aria-checked", st.auto ? "true" : "false");
		follow.title = st.auto
			? "On: the wallpaper switches with the theme"
			: "Off: the wallpaper stays as you set it";
		if (active === "__custom__") {
			hint.textContent = "Your own background from Settings is on. Pick a wallpaper here to replace it.";
		} else if (st.auto) {
			hint.textContent = "Follow theme is on. Each theme has its own wallpaper. Click a card to switch.";
		} else {
			hint.textContent = "Click a wallpaper to set it as the My Browser background.";
		}
		paintOwnBg(st.wp || "");
	}

	follow.addEventListener("click", () => setAuto(!state().auto));
	window.__wpRefresh = render;
	window.addEventListener("focus", render);
	document.addEventListener("visibilitychange", () => {
		if (!document.hidden) render();
	});
	render();
})();
