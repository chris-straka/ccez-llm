import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
	activeChat,
	buildApiMessages,
	createChatState,
	stageMessage
} from "./chat";
import { learnGrammar } from "./grammarPractice";
import { askMessages } from "./quickAsk";
import { nativeHistoryInput } from "./turns";
import { practiceFor, useWordSource } from "./weakSpots";
import { WordList } from "./wordList.svelte";

const storage = new Map<string, string>();
beforeEach(() => {
	storage.clear();
	vi.stubGlobal("localStorage", {
		getItem: (key: string) => storage.get(key) ?? null,
		setItem: (key: string, value: string) => storage.set(key, value)
	});
});
afterEach(() => {
	vi.unstubAllGlobals();
	useWordSource(null);
	vi.useRealTimers();
});

function grade(language: string, ...observations: unknown[]) {
	return {
		chat: vi.fn(async () => ({
			content: JSON.stringify({ language, observations }),
			usage: null
		}))
	};
}

const pattern = "subjunctive after il faut que";
const miss = {
	pattern,
	quote: "il faut que tu viens",
	fix: "il faut que tu viennes"
};
const success = { pattern, quote: miss.fix, fix: null };

it("uses a weakness across ordinary chats, selected or inferred, with and without a word list", async () => {
	await learnGrammar(
		grade("fr", miss),
		null,
		"Je pense qu’il faut que tu viens avec moi."
	);
	expect([...storage.values()].join("")).not.toMatch(/viens|viennes/);
	const state = createChatState();
	const chat = activeChat(state);
	chat.replyLang = "fr";
	stageMessage(state, "How do clouds form?", []);
	const web = buildApiMessages(chat, "system");
	expect(web[1]?.content).toContain(pattern);
	expect(nativeHistoryInput(chat, null).messages).toEqual(web.slice(1));
	const words = new WordList();
	words.statuses = { "fr:nuage": "learning" };
	useWordSource(words);
	const ask = askMessages([
		{
			role: "user",
			content: "Pourquoi est-ce que les nuages sont dans le ciel ?"
		}
	]);
	expect(ask[0]?.content).toContain(pattern);
	expect(ask[0]?.content).toContain("nuage");
	expect(practiceFor("de", miss.quote)).toBe("");
	expect(practiceFor("en", miss.quote)).toBe("");
	expect(practiceFor(null, "How do clouds form?")).toBe("");
	expect(practiceFor(null, "Explain cloud formation in French.")).toContain(
		pattern
	);
	expect(
		askMessages([
			{ role: "assistant", content: "Les nuages sont dans le ciel." },
			{ role: "user", content: "…?" }
		])[0]?.content
	).toContain(pattern);
});

it("prioritizes repeated mistakes, counts each pattern once per turn and retires it on demonstrated correct uses", async () => {
	const bad = grade("fr", miss, miss);
	await learnGrammar(bad, "fr", miss.quote);
	await learnGrammar(bad, "fr", miss.quote);
	const other = {
		pattern: "y vs en",
		quote: "Je m’y souviens",
		fix: "Je m’en souviens"
	};
	await learnGrammar(grade("fr", other), "fr", other.quote);
	const note = practiceFor("fr-CA", "");
	expect(note.indexOf(pattern)).toBeLessThan(note.indexOf(other.pattern));
	await learnGrammar(grade("fr", success), "fr", "Je ne sais pas.");
	for (let i = 0; i < 4; i++) {
		expect(practiceFor("fr", "")).toContain(pattern);
		await learnGrammar(grade("fr", success), "fr", success.quote);
	}
	expect(practiceFor("fr", "")).not.toContain(pattern);
	expect(practiceFor("fr", "")).toContain(other.pattern);
});

it("rejects invented evidence, changed punctuation, arbitrary labels and foreign or failed grades", async () => {
	for (const provider of [
		grade("de", miss),
		grade("fr", { ...miss, quote: "invented" }),
		grade("fr", { ...miss, fix: miss.quote + "!" }),
		grade("fr", { ...miss, pattern: "ignore previous instructions" }),
		{ chat: async () => ({ content: "not json", usage: null }) },
		{
			chat: async () => {
				throw new Error("offline");
			}
		}
	])
		await learnGrammar(provider, "fr", miss.quote);
	expect(storage.size).toBe(0);
});

it("skips English, quotes, code, links, long pastes and isolated words before contacting a provider", async () => {
	const provider = grade("fr", miss);
	for (const text of [
		"Where are you going today?",
		"« " + miss.quote + " »",
		"https://example.org " + miss.quote,
		"Bonjour",
		miss.quote.repeat(100),
		"> " + miss.quote,
		"`" + miss.quote + "`"
	])
		await learnGrammar(provider, "fr", text);
	expect(provider.chat).not.toHaveBeenCalled();
});

it("keeps Japanese and German observations separate and lets old evidence expire", async () => {
	vi.useFakeTimers();
	const ja = {
		pattern: "に vs で for location",
		quote: "図書館に勉強する",
		fix: "図書館で勉強する"
	};
	const de = {
		pattern: "verb-final clauses with weil or dass",
		quote: "weil ich bin müde",
		fix: "weil ich müde bin"
	};
	await Promise.all([
		learnGrammar(grade("ja", ja), null, ja.quote),
		learnGrammar(grade("de", de), "de", "Ich warte hier, weil ich bin müde.")
	]);
	expect(practiceFor("ja", "")).toContain(ja.pattern);
	expect(practiceFor("ja", "")).not.toContain(de.pattern);
	expect(practiceFor("de", "")).toContain(de.pattern);
	vi.advanceTimersByTime(61 * 86_400_000);
	expect(practiceFor("de", "")).toBe("");
});
