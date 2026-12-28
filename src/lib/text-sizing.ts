import { ui } from "./ui.svelte";
import {
	type AppSettings,
	CHAT_WIDTH_DEFAULT,
	PROMPT_WIDTH_BASE_REM,
	stepFontScale,
	stepChatWidth,
	stepPromptWidth,
	effectiveChatWidth
} from "./settings";
import { zoomNarrows } from "./keybindings";

/** Menu, keyboard and pinch gestures share the same limits. Wheel events
 * deliberately stay with scrolling because trackpads emit momentum events. */
export function createTextSizing(env: {
	readonly settings: Pick<
		AppSettings,
		"fontScale" | "promptScale" | "chatWidth" | "promptWidth"
	>;
	readonly phone: boolean;
	persist: () => void;
	toast: (text: string) => void;
}) {
	/** UI text scale in 10% steps (50–2000% everywhere). */
	function adjustFontScale(delta: number, quiet = false): void {
		const next = stepFontScale(env.settings.fontScale, delta);
		if (next === env.settings.fontScale) return;
		env.settings.fontScale = next;
		env.persist();
		// Pinch zoom toasts once on release (after the final step),
		// not per step — a held pinch would strobe the toast.
		if (!quiet) env.toast(ui("Text size {0}%", Math.round(next * 100)));
	}
	/** Chat-column width in 2rem steps (desktop only — phones fix it
at 46rem). Shift siblings of the text-size chords, above. */
	function adjustChatWidth(delta: number): void {
		if (env.phone) return;
		const current = env.settings.chatWidth ?? CHAT_WIDTH_DEFAULT;
		const next = stepChatWidth(current, delta);
		if (next === current) {
			env.toast(ui("Chat width {0} rem (limit)", current));
			return;
		}
		env.settings.chatWidth = next;
		env.persist();
		env.toast(ui("Chat width {0} rem", next));
	}
	/** Prompt-only text size in 10% steps (50–2000%): ⌘[ / ⌘]
	 * resizes the composer without touching message text. */
	function adjustPromptScale(delta: number): void {
		const current = env.settings.promptScale ?? 1;
		const next = stepFontScale(current, delta);
		if (next === current) {
			env.toast(ui("Prompt text size {0}% (limit)", Math.round(current * 100)));
			return;
		}
		env.settings.promptScale = next;
		env.persist();
		env.toast(ui("Prompt text size {0}%", Math.round(next * 100)));
	}
	/** Prompt-only width in 2rem steps (desktop only — phones fill
	 * the viewport): ⇧⌘[ / ⇧⌘] widens the composer, never the
	 * column. */
	function adjustPromptWidth(delta: number): void {
		if (env.phone) return;
		const cap = effectiveChatWidth(
			env.phone,
			env.settings.fontScale,
			env.settings.chatWidth ?? CHAT_WIDTH_DEFAULT
		);
		const stored = env.settings.promptWidth ?? PROMPT_WIDTH_BASE_REM;
		const current = Math.min(stored, cap);
		const next = stepPromptWidth(stored, cap, delta);
		if (next === current) {
			env.toast(ui("Prompt width {0} rem (limit)", current));
			return;
		}
		env.settings.promptWidth = next;
		env.persist();
		env.toast(ui("Prompt width {0} rem", next));
	}

	function shortcut(
		action: "zoom" | "prompt-zoom" | "prompt-width",
		event: Pick<KeyboardEvent, "key" | "code" | "shiftKey">
	) {
		if (action === "zoom") {
			const dir = zoomNarrows(event) ? -1 : 1;
			if (event.shiftKey) adjustChatWidth(dir * 2);
			else adjustFontScale(dir * 0.1);
		} else {
			const dir = event.code === "BracketLeft" ? -1 : 1;
			if (action === "prompt-zoom") adjustPromptScale(dir * 0.1);
			else adjustPromptWidth(dir * 2);
		}
	}
	return {
		shortcut,
		adjustFontScale,
		showSize: () =>
			env.toast(ui("Text size {0}%", Math.round(env.settings.fontScale * 100)))
	};
}
