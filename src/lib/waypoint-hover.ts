/** Reveal the middle entry without moving the keyboard cursor. On hover,
 * preserve the reader's scroll position and any focused menu item. */
export function showMiddleWaypoint(menu: HTMLElement, reason: "pin" | "hover") {
	if (
		reason === "hover" &&
		(menu.scrollTop > 0 || menu.contains(document.activeElement))
	)
		return;
	const items = menu.querySelectorAll<HTMLElement>('button[role="menuitem"]');
	items[Math.floor((items.length - 1) / 2)]?.scrollIntoView({
		block: "nearest"
	});
}

/** Reveal the rail within 64px. Keep pointer movement outside Svelte
 * and measure at most once per frame while the rail is mounted. */
export function watchWaypointHover(rail: HTMLElement) {
	if (
		typeof window.matchMedia !== "function" ||
		window.matchMedia("(hover: none)").matches
	)
		return;
	const radius = 64;
	let frame: number | undefined;

	function move(event: MouseEvent) {
		if (frame !== undefined) return;
		const { clientX: x, clientY: y } = event;
		frame = requestAnimationFrame(() => {
			frame = undefined;
			const rect = rail.getBoundingClientRect();
			rail.classList.toggle(
				"wp-near",
				x >= rect.left - radius &&
					x <= rect.right + radius &&
					y >= rect.top - radius &&
					y <= rect.bottom + radius
			);
		});
	}
	function leave() {
		if (frame !== undefined) cancelAnimationFrame(frame);
		frame = undefined;
		rail.classList.remove("wp-near");
	}
	function enter() {
		const menu = rail.querySelector<HTMLElement>(".wp-menu");
		if (menu) showMiddleWaypoint(menu, "hover");
	}
	rail.addEventListener("mouseenter", enter);
	window.addEventListener("mousemove", move, { passive: true });
	document.documentElement.addEventListener("mouseleave", leave);
	return () => {
		rail.removeEventListener("mouseenter", enter);
		window.removeEventListener("mousemove", move);
		document.documentElement.removeEventListener("mouseleave", leave);
		leave();
	};
}
