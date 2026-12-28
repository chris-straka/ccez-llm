import {
	isKeyboardOpen,
	kbFreshOpen,
	keyboardOverlapPx,
	pinArmStart,
	settlePin
} from "./viewportReflow";

function editableFocused(): boolean {
	const active = document.activeElement;
	return (
		active instanceof HTMLElement &&
		active.closest(
			'textarea, input:not([type="checkbox"]):not([type="radio"]), [contenteditable="true"]'
		) !== null
	);
}

function setHeight(root: HTMLElement, height: number | null): void {
	root.style.height = height === null ? "" : `${height}px`;
	const overlap =
		height === null ? 0 : keyboardOverlapPx(window.innerHeight, height);
	root.style.setProperty("--kb-height", `${overlap}px`);
}

/**
 * Some phone WebViews shrink the layout with the keyboard. Others only
 * shrink the visual viewport, so the composer needs a temporary height.
 * Wait for stable geometry to choose between them. Once pinned, follow
 * each animation frame so the composer keeps up with the keyboard.
 */
export function watchKeyboardViewport(env: {
	phoneRoot: () => HTMLElement | undefined;
	onSettled: () => void;
}): () => void {
	const viewport = window.visualViewport;
	if (!viewport) return () => {};
	let timer: number | undefined;
	let pin = pinArmStart();
	let fullHeight = window.innerHeight;
	let closedFrames = 0;

	function settle(): void {
		timer = undefined;
		const root = env.phoneRoot();
		const vv = window.visualViewport;
		if (root && vv) {
			// A focused field can shrink both viewports together. In that case
			// preserve the larger baseline for the next keyboard opening.
			const result = settlePin(
				pin,
				fullHeight,
				window.innerHeight,
				isKeyboardOpen(window.innerHeight, vv.height),
				100,
				!editableFocused()
			);
			if (pin.armed !== result.pin.armed)
				setHeight(root, result.pin.armed ? vv.height : null);
			pin = result.pin;
			fullHeight = result.fullHeight;
		}
		env.onSettled();
	}

	function onResize(): void {
		const root = env.phoneRoot();
		const vv = window.visualViewport;
		if (root && vv) {
			const open = isKeyboardOpen(window.innerHeight, vv.height);
			if (kbFreshOpen(closedFrames, open) || (!open && pin.armed)) {
				pin = pinArmStart();
				setHeight(root, null);
			} else if (open && pin.armed) {
				setHeight(root, vv.height);
			}
			closedFrames = open ? 0 : closedFrames + 1;
		}
		if (timer !== undefined) window.clearTimeout(timer);
		timer = window.setTimeout(settle, 250);
	}

	viewport.addEventListener("resize", onResize);
	viewport.addEventListener("scroll", onResize);
	return () => {
		viewport.removeEventListener("resize", onResize);
		viewport.removeEventListener("scroll", onResize);
		if (timer !== undefined) window.clearTimeout(timer);
	};
}
