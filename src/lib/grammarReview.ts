import { loadDraftAnnotations } from "./annotation-drafts-store";
import type { Chat } from "./chat";
import { extractCorrection } from "./correction";
import { interestSource, noteInterest } from "./grammarHistory";
import {
	classifyInterests,
	lookupInterest,
	questionInterest,
	safeExcerpt,
	writingStudyLanguage,
	studyLanguage,
	type Interest
} from "./grammarInterests";
import { paragraphForQuote } from "./quote-match";
import { aidDisplayText } from "./reading";
import type { ChatProvider } from "./providers/types";

const localKey = "ccez-llm-grammar-card-import-v1";
const reviewedKey = "ccez-llm-grammar-reviewed-v1";

// Old structured cards already name a construction. This pass needs no
// provider and never reads a word's meaning as a grammar label.
export function importCardNames(chats: Chat[]) {
	try {
		if (localStorage.getItem(localKey)) return;
		for (const chat of chats) {
			for (const note of loadDraftAnnotations(chat.id)) {
				const form = note.card?.construction;
				if (
					!note.answer ||
					note.card?.partial ||
					!form ||
					form.words === form.name
				)
					continue;
				const lang = studyLanguage(
					note.card?.lang ?? note.story?.lang ?? chat.replyLang
				);
				if (lang)
					noteInterest(
						lang,
						form.name,
						true,
						interestSource(true, note.answeredAt)
					);
			}
		}
		localStorage.setItem(localKey, "1");
	} catch {
		/* Retry after a storage failure. */
	}
}

export function reviewItems(chats: Chat[]) {
	const items = new Map<string, Interest & { studiedAt: number | undefined }>();
	for (const chat of chats) {
		if (chat.listen || chat.music) continue;
		for (const [i, message] of chat.messages.entries()) {
			if (
				chat.game ||
				message.role !== "user" ||
				message.error ||
				message.attachments?.length ||
				message.pasteFolds?.length
			)
				continue;
			const next = chat.messages[i + 1];
			if (
				next?.role !== "assistant" ||
				next.error ||
				next.clip ||
				!next.content.trim()
			)
				continue;
			const text = message.content.trim();
			if (!safeExcerpt(text) || !text) continue;
			const { body, correction } = extractCorrection(next.content);
			const prior = chat.messages[i - 1];
			const item = questionInterest(
				chat.replyLang,
				text,
				body,
				prior?.role === "assistant" ? prior.content : ""
			);
			if (item) items.set(message.id, { ...item, studiedAt: message.sentAt });
			else {
				const lang = writingStudyLanguage(text, chat.replyLang, correction);
				if (
					!lang ||
					text === correction ||
					/["“”«»「」]/.test(text) ||
					!/\p{L}.*\p{L}/u.test(text)
				)
					continue;
				items.set(message.id, {
					studiedAt: message.sentAt,
					lang,
					writing: text,
					...(correction && safeExcerpt(correction) ? { correction } : {})
				});
			}
		}
		for (const note of loadDraftAnnotations(chat.id)) {
			if (!note.answer) continue;
			const source =
				note.story?.title ??
				chat.messages.find((m) => m.id === note.messageId)?.content ??
				"";
			const query = {
				quote: note.quote,
				question: note.comment,
				lang: note.card?.lang ?? note.story?.lang ?? chat.replyLang,
				context: paragraphForQuote(
					aidDisplayText(source),
					note.quote,
					note.at,
					"prompt"
				)
			};
			const lookup = lookupInterest(query, note.answer, note.card);
			if (lookup) items.set(note.id, { ...lookup, studiedAt: note.answeredAt });
			note.thread?.forEach((turn, i) => {
				const follow =
					turn.a && lookupInterest({ ...query, question: turn.q }, turn.a);
				if (follow)
					items.set(note.id + "-" + i, {
						...follow,
						studiedAt: turn.answeredAt
					});
			});
		}
	}
	return items;
}

// Checkpoint successful items, including deliberate abstentions. Keep local message IDs here and
// omit them from both the model request and the practice journal.
export async function reviewChats(
	provider: Pick<ChatProvider, "chat">,
	chats: Chat[],
	progress: (n: number, total: number) => void
) {
	const reviewed = new Set<string>(
		JSON.parse(localStorage.getItem(reviewedKey) ?? "[]") as string[]
	);
	const items = [...reviewItems(chats)].filter(([id]) => !reviewed.has(id));
	progress(0, items.length);
	let completed = 0;
	for (let i = 0; i < items.length; i += 5) {
		const batch = items.slice(i, i + 5);
		const retry = await classifyInterests(
			provider,
			batch.map(([, { studiedAt, ...item }]) => {
				void studiedAt;
				return item;
			}),
			true,
			batch.map(([, item]) => item.studiedAt)
		);
		for (const [index, [id]] of batch.entries()) {
			if (retry.has(index)) continue;
			reviewed.add(id);
			completed++;
		}
		localStorage.setItem(reviewedKey, JSON.stringify([...reviewed]));
		progress(completed, items.length);
	}
	if (completed < items.length)
		throw new Error("Some grammar items need another review");
}
