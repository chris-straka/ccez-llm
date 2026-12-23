import { formatText } from "./ui-format";
/** English UI copy doubles as a readable fallback. Only pass app-owned
 * labels here. Chat text, model output and titles belong in the arguments. */
type Messages = Record<string, string>;
const packs = import.meta.glob<Messages>("./ui/*.json", { import: "default" });
let messages = $state.raw<Messages>({});
let language = $state("en");

export function uiLocale(): string {
	return language;
}

export function ui(key: string, ...values: unknown[]): string;
export function ui(
	key: string | null | undefined,
	...values: unknown[]
): string | undefined;
export function ui(
	key: string | null | undefined,
	...values: unknown[]
): string | undefined {
	if (key == null) return undefined;
	const text = Object.hasOwn(messages, key) ? (messages[key] ?? key) : key;
	return formatText(text, ...values);
}

/** One language per window, following the active chat. The effect's cleanup
 * retires a pending import when a shortcut or chat switch overtakes it. */
export function followLanguage(code: string | null): () => void {
	let current = true;
	const set = (locale: string, labels: Messages) => {
		if (!current) return;
		language = locale;
		messages = labels;
		document.documentElement.lang = locale;
	};
	const load = code && packs[`./ui/${code}.json`];
	if (load) {
		void load().then(
			(labels) => set(code, labels),
			() => set("en", {})
		);
	} else {
		set("en", {});
	}
	return () => {
		current = false;
	};
}

/** In French and other Romance languages the language is lowercase
 * inside a sentence, even when it is capitalized on the menu. */
export function languageInText(name: string): string {
	const label = ui(name);
	return ["fr", "es", "it", "pt", "ro"].includes(language)
		? label.charAt(0).toLocaleLowerCase(language) + label.slice(1)
		: label;
}
