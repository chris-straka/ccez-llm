import { createChordCompositionGuard } from "./chord-composition";
import { isImeKey } from "./editContext";
import { counterPeekStep, imeOwnsKey, keyFacts } from "./keybindings";
import { isEscapeHold } from "./scrollkeys";

const COUNTER_DELAY_MS = 120;

/** Capture shortcuts before an editor can swallow them. Modifier feedback
 * stays in the bubble phase so a consumed chord keeps its own behavior. */
export function createShortcutKeys(exitFullscreen: () => Promise<void>) {
	let altHeld = $state(false);
	let counterPeek = $state(false);
	let timer: ReturnType<typeof setTimeout> | null = null;
	let escapeAt = 0;

	function cancelPeek() {
		if (timer !== null) clearTimeout(timer);
		timer = null;
	}

	function reset() {
		cancelPeek();
		counterPeek = false;
		altHeld = false;
		escapeAt = 0;
	}

	function modifier(event: KeyboardEvent) {
		if (event.key === "Alt") altHeld = event.type === "keydown";
		const step = counterPeekStep({
			...keyFacts(event),
			type: event.type === "keyup" ? "keyup" : "keydown",
			repeat: event.repeat
		});
		if (!step) return;
		cancelPeek();
		if (step === "hide") counterPeek = false;
		else
			timer = setTimeout(() => {
				timer = null;
				counterPeek = true;
			}, COUNTER_DELAY_MS);
	}

	/** Only start timing once higher-priority handlers (reader, IME,
	 * language menu) have declined Escape. Repeats keep the first time. */
	function noteEscape(event: KeyboardEvent) {
		if (event.key === "Escape" && !event.repeat) escapeAt = Date.now();
	}

	function exit() {
		escapeAt = 0;
		void exitFullscreen();
	}

	function release(event: KeyboardEvent) {
		if (event.key !== "Escape") return;
		if (isEscapeHold(escapeAt, Date.now())) exit();
		else escapeAt = 0;
	}

	function watch(
		signal: AbortSignal,
		browserKey: (event: KeyboardEvent) => boolean,
		onKey: (event: KeyboardEvent) => void
	) {
		const composition = createChordCompositionGuard(document);
		window.addEventListener(
			"keydown",
			(event) => {
				if (browserKey(event)) return;
				if (
					imeOwnsKey({
						...keyFacts(event),
						isComposing: event.isComposing,
						keyCode: event.keyCode
					})
				)
					return;
				onKey(event);
				// A physical bracket key can also start a dead-key composition.
				if (event.defaultPrevented && (isImeKey(event) || event.key === "Dead"))
					composition.undo(event.target);
			},
			{ capture: true, signal }
		);
		window.addEventListener("keydown", modifier, { signal });
		window.addEventListener("keyup", modifier, { signal });
		window.addEventListener("keyup", release, { signal });
		window.addEventListener("blur", reset, { signal });
		signal.addEventListener(
			"abort",
			() => {
				composition.dispose();
				reset();
			},
			{ once: true }
		);
	}

	return {
		get altHeld() {
			return altHeld;
		},
		get counterPeek() {
			return counterPeek;
		},
		get escapeAt() {
			return escapeAt;
		},
		noteEscape,
		exit,
		watch
	};
}
