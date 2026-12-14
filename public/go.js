"use strict";

(() => {
	const loading = document.getElementById("loading");
	const err = document.getElementById("err");
	const frameEl = document.getElementById("frame");
	const retryBtn = document.getElementById("retry");

	const SEARCH = "https://duckduckgo.com/?q=";

	const params = new URLSearchParams(location.search);
	const target = params.get("url") || params.get("q") || "";
	const asQuery = !params.get("url");

	function fail(e) {
		loading.classList.remove("gone");
		loading.querySelector("p").textContent = "The proxy could not start.";
		err.hidden = false;
		err.textContent = String(e && e.message ? e.message : e);
		if (retryBtn) retryBtn.hidden = false;
	}

	async function dropOldWorkers() {
		try {
			for (const reg of await navigator.serviceWorker.getRegistrations()) {
				const url = (reg.active || reg.waiting || reg.installing || {}).scriptURL || "";
				if (/\/uv\//.test(url) || /register-sw\.js$/.test(url)) await reg.unregister();
			}
		} catch (e) {
			/* nothing to clean */
		}
	}

	async function waitForWorker(reg) {
		if (navigator.serviceWorker.controller) return navigator.serviceWorker.controller;
		await new Promise((done) => {
			if (reg.active) return done();
			const sw = reg.installing || reg.waiting;
			if (sw) {
				sw.addEventListener("statechange", () => {
					if (sw.state === "activated") done();
				});
			} else done();
		});
		if (navigator.serviceWorker.controller) return navigator.serviceWorker.controller;
		await new Promise((done) =>
			navigator.serviceWorker.addEventListener("controllerchange", done, { once: true })
		);
		return navigator.serviceWorker.controller || reg.active;
	}

	// The first request is sometimes lost. Ask again until the frame moves.
	function watch(frame, url) {
		let tries = 0;
		const timer = setInterval(() => {
			let here = "about:blank";
			try {
				here = frameEl.contentWindow.location.href;
			} catch (e) {
				here = "moved";
			}
			if (here && here !== "about:blank") {
				clearInterval(timer);
				return;
			}
			if (++tries > 8) {
				clearInterval(timer);
				loading.classList.remove("gone");
				loading.querySelector("p").textContent = "This page did not open.";
				err.hidden = false;
				err.textContent = url;
				if (retryBtn) retryBtn.hidden = false;
				return;
			}
			try {
				frame.go(url);
			} catch (e) {
				/* try again on the next tick */
			}
		}, 1500);
	}

	async function boot(url) {
		const { Controller } = $scramjetController;
		const Epoxy = EpoxyTransport.default || EpoxyTransport;

		await dropOldWorkers();

		const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
		const sw = await waitForWorker(reg);
		if (!sw) throw new Error("The service worker did not start.");

		const wispUrl =
			(location.protocol === "https:" ? "wss" : "ws") + "://" + location.host + "/wisp/";
		const transport = new Epoxy({ wisp: wispUrl });
		if (typeof transport.init === "function") await transport.init();

		const controller = new Controller({ serviceworker: sw, transport });
		if (typeof controller.wait === "function") await controller.wait();

		const frame = controller.createFrame(frameEl);
		frame.go(url);
		window.__fernFrame = frame;
		loading.classList.add("gone");
		watch(frame, url);
	}

	if (retryBtn) retryBtn.addEventListener("click", () => location.reload());

	if (!target) {
		fail(new Error("No address was given. Use /go?url=https://example.com"));
		return;
	}

	boot(asQuery ? SEARCH + encodeURIComponent(target) : target).catch(fail);
})();
