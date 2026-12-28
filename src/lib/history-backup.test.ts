import { describe, it, expect } from "vitest";
import { CHAT_STORAGE_KEY } from "./chat-archive";
import { createChatState, renameChat } from "./chat";
import { defaultSettings, STORAGE_KEY } from "./settings";
import { DRAFT_KEY } from "./annotation-drafts-store";
import {
	exportHistory,
	parseBackup,
	restoreHistory,
	recoveryFiles
} from "./history-backup";

function profile() {
	const values = new Map<string, string>([
		[
			CHAT_STORAGE_KEY,
			JSON.stringify([
				{
					id: "c",
					title: "Lyon",
					createdAt: 1,
					summaryThrough: "m",
					messages: [
						{
							id: "m",
							role: "user",
							content: "Bonjour",
							attachments: [
								{ id: "file", name: "test.txt", text: "merci", kind: "text" }
							]
						}
					]
				}
			])
		],
		[
			DRAFT_KEY,
			JSON.stringify({
				c: [
					{
						id: "a",
						messageId: "m",
						quote: "Bonjour",
						comment: "Greeting",
						answer: "Hello",
						at: 0,
						thread: [{ q: "Formal?", a: "Yes" }]
					}
				]
			})
		]
	]);
	const store = {
		getItem: (k: string) => values.get(k) ?? null,
		setItem: (k: string, v: string) => void values.set(k, v),
		removeItem: (k: string) => void values.delete(k)
	};
	const settings = defaultSettings();
	settings.providers.deepseek!.apiKey = "private-credential";
	settings.providers.deepseek!.baseUrl = "https://custom.test/private";
	settings.theme = "dark";
	const state = createChatState(store);
	return { store, settings, state, values };
}

describe("portable backups", () => {
	it("preserves attachments, notes, follow-ups and watermarks, excluding account details", () => {
		const { store, settings, state } = profile();
		const raw = exportHistory(store, settings);
		expect(raw).not.toMatch(/private-credential|apiKey|custom.test/);
		settings.theme = "light";
		settings.keepRecentOnly = true;
		const original = state.chats[0]!;
		const backup = parseBackup(raw);
		expect(restoreHistory(store, state, settings, backup, true)).toBe(1);
		expect(settings.theme).toBe("dark");
		expect(settings.keepRecentOnly).toBe(false);
		expect(settings.providers.deepseek!.apiKey).toBe("private-credential");
		expect(store.getItem(STORAGE_KEY)).not.toContain("private-credential");
		expect(state.chats[0]).toBe(original);
		const copy = state.chats[1]!;
		expect(copy.id).not.toBe(original.id);
		expect(copy.summaryThrough).toBe(copy.messages[0]?.id);
		expect(copy.messages[0]?.attachments?.[0]?.text).toBe("merci");
		const restored = parseBackup(exportHistory(store, settings));
		expect(restored.notes[copy.id]?.[0]).toMatchObject({
			messageId: copy.messages[0]?.id,
			thread: [{ q: "Formal?", a: "Yes" }]
		});
		renameChat(state, copy.id, "Edited", store);
		expect(createChatState(store).chats[1]?.title).toBe("Edited");
	});
	it("ignores provider overrides and never applies preferences without opt-in", () => {
		const { store, settings, state } = profile();
		const file = JSON.parse(exportHistory(store, settings)) as {
			preferences: Record<string, unknown>;
		};
		file.preferences.providers = {
			deepseek: { baseUrl: "https://elsewhere.test" }
		};
		settings.theme = "light";
		const backup = parseBackup(JSON.stringify(file));
		expect(backup.preferences.providers).toBeUndefined();
		restoreHistory(store, state, settings, backup, false);
		expect(settings.theme).toBe("light");
	});
	it.each([CHAT_STORAGE_KEY, STORAGE_KEY, DRAFT_KEY])(
		"rolls back a failed write of %s",
		(key) => {
			const { store, state, settings, values } = profile();
			const before = new Map(values);
			const set = store.setItem;
			store.setItem = (k, v) => {
				if (k === key) throw new Error("Quota");
				set(k, v);
			};
			expect(() =>
				restoreHistory(
					store,
					state,
					settings,
					parseBackup(exportHistory(store, settings)),
					true
				)
			).toThrow(/storage/);
			expect(values).toEqual(before);
			expect(state.chats).toHaveLength(1);
		}
	);
	it("rejects unknown formats, unsafe fields and malformed data before changing anything", () => {
		const { store, settings } = profile();
		const file = JSON.parse(exportHistory(store, settings)) as Record<
			string,
			unknown
		>;
		for (const bad of [
			{ version: 3 },
			{ preferences: { systemPrompt: [] } },
			{ chats: [{ id: "a", messages: [{ role: "user", content: {} }] }] },
			{ notes: { absent: [] } },
			{ preferences: { apiKey: "x" } },
			{ notes: { c: [{}] } }
		]) {
			expect(() => parseBackup(JSON.stringify({ ...file, ...bad }))).toThrow();
		}
	});
	it("keeps imported unanswered notes manual and preserves the source record", () => {
		const { store, state, settings } = profile();
		const original = {
			id: "n",
			messageId: "m",
			quote: "Bonjour",
			comment: "ask",
			extra: "untouched"
		};
		store.setItem(DRAFT_KEY, JSON.stringify({ c: [original] }));
		restoreHistory(
			store,
			state,
			settings,
			parseBackup(exportHistory(store, settings)),
			false
		);
		const stored = JSON.parse(store.getItem(DRAFT_KEY)!) as Record<
			string,
			unknown[]
		>;
		expect(stored.c).toEqual([original]);
		expect(stored[state.chats[1]!.id]?.[0]).toMatchObject({
			manualRetry: true
		});
	});
	it("can restore into a damaged profile while keeping readable rows and both originals", () => {
		const { store, settings } = profile();
		const backup = parseBackup(exportHistory(store, settings));
		const broken = JSON.stringify([
			{
				id: "old",
				messages: [null, { id: "ok", role: "user", content: "still here" }]
			},
			null
		]);
		store.setItem(CHAT_STORAGE_KEY, broken);
		store.setItem(DRAFT_KEY, "truncated{");
		const state = createChatState(store);
		expect(state.chats[0]?.messages).toHaveLength(1);
		expect(restoreHistory(store, state, settings, backup, false)).toBe(1);
		expect(recoveryFiles(store)).toEqual({
			chats: broken,
			notes: "truncated{"
		});
		const reloaded = createChatState(store);
		expect(reloaded.chats.map((c) => c.messages[0]?.content)).toEqual([
			"still here",
			"Bonjour"
		]);
		expect(
			parseBackup(exportHistory(store, settings)).notes[reloaded.chats[1]!.id]
		).toHaveLength(1);
	});
	it("refuses to restore over a damaged profile without space for the original", () => {
		const { store, settings, state } = profile();
		const backup = parseBackup(exportHistory(store, settings));
		store.setItem(CHAT_STORAGE_KEY, "broken");
		store.setItem = () => {
			throw new Error("Quota");
		};
		expect(() => restoreHistory(store, state, settings, backup, false)).toThrow(
			/safely/
		);
		expect(store.getItem(CHAT_STORAGE_KEY)).toBe("broken");
		expect(state.chats).toHaveLength(1);
	});
	it("offers unreadable bytes before a successful save", () => {
		const { store } = profile();
		store.setItem(CHAT_STORAGE_KEY, "partial[");
		expect(recoveryFiles(store).chats).toBe("partial[");
	});
});
