import { consumeEvent, isInspectFieldTarget } from "./events";
import {
	clampStrokeStep,
	getInspectData,
	inspectLangFor,
	isHanChar
} from "./inspect";
import { fetchStrokePaths } from "./kanjivg";
import { inspectStepAction, keyFacts } from "./keybindings";
import type { HanOverlayLang } from "./reading";

const HOLD_DELAY_MS = 280;
const REPEAT_MS = 85;

/** One trail of Han components. Moving along it replaces the stroke preview
 * and cancels any held arrow, while keeping the chosen reading language. */
export function createCharacterInspector(load = fetchStrokePaths) {
	let char = $state<string | null>(null);
	let trail = $state<string[]>([]);
	let lang = $state<HanOverlayLang>("zh");
	let stroke = $state(1);
	let paths = $state<string[] | null>(null);
	const data = $derived(char ? getInspectData(char) : null);
	let request = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let repeated = false;

	function show(next: string | null) {
		stopHold();
		repeated = false;
		const id = ++request;
		char = next;
		stroke = 1;
		paths = null;
		if (!next) return;
		void load(next).then((result) => {
			// Going back can return to the same character before the first load ends.
			if (id === request && result?.length) paths = result;
		});
	}

	function open(quote: string, context: string) {
		trail = [];
		lang = inspectLangFor(quote, context);
		show(quote);
	}

	function into(part: string) {
		if (!char || part === char || !isHanChar(part)) return;
		trail.push(char);
		show(part);
	}

	function back() {
		// Android Back at the root closes the overlay.
		show(trail.pop() ?? null);
	}

	function close() {
		trail = [];
		show(null);
	}

	function step(delta: 1 | -1) {
		const total = paths?.length ?? data?.strokeCount ?? 1;
		stroke = clampStrokeStep(stroke, delta, total);
	}

	function startHold(delta: 1 | -1) {
		stopHold();
		repeated = false;
		const tick = () => {
			if (!paths?.length) return;
			repeated = true;
			step(delta);
			timer = setTimeout(tick, REPEAT_MS);
		};
		timer = setTimeout(tick, HOLD_DELAY_MS);
	}

	function stopHold() {
		clearTimeout(timer);
	}

	/** A release click after a hold must not advance an extra stroke. */
	function click(delta: 1 | -1) {
		if (!repeated) step(delta);
		repeated = false;
	}

	function handleKey(event: KeyboardEvent): boolean {
		if (!char) return false;
		const delta = inspectStepAction({
			...keyFacts(event),
			inspectOpen: true,
			inField: isInspectFieldTarget(event.target)
		});
		if (delta === null) return false;
		consumeEvent(event);
		step(delta);
		return true;
	}

	return {
		get char() {
			return char;
		},
		get canBack() {
			return trail.length > 0;
		},
		get data() {
			return data;
		},
		get stroke() {
			return stroke;
		},
		get paths() {
			return paths;
		},
		get lang() {
			return lang;
		},
		set lang(value: HanOverlayLang) {
			lang = value;
		},
		open,
		into,
		back,
		close,
		startHold,
		stopHold,
		click,
		handleKey
	};
}
