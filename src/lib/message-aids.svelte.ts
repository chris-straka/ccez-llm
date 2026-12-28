import { SvelteMap, SvelteSet } from "svelte/reactivity";
import { createRefMemo } from "./aidLoading";
import type { ChatMsg, ChatMsgId } from "./chat";
import { errorMessage } from "./errors";
import { toggleSingleAid } from "./message-actions";
import type { ChatProvider } from "./providers/types";
import {
	aidDisplayText,
	aidFailureToast,
	aidTargetLines,
	offeredLocalAids,
	runModelAid,
	selectAidInput,
	spliceAidResult,
	type LocalAid
} from "./reading";

interface AidHost {
	provider(): Promise<ChatProvider | null>;
	missingKey(): void;
	modelError(message: string | null): void;
	localError(message: string): void;
}

type Source = Pick<ChatMsg, "id" | "content">;
interface ModelReading {
	source: string;
	kind: string;
	text: string;
	pinned: boolean;
}

/** Local readings can coexist with a model reading on a multilingual message.
 * The buttons and keyboard shortcuts share the same pins. */
export function createMessageAids(host: AidHost) {
	const pins = new SvelteMap<ChatMsgId, LocalAid[]>();
	const loading = new SvelteSet<ChatMsgId>();
	const readings = new SvelteMap<ChatMsgId, ModelReading>();
	const pending = new SvelteMap<
		ChatMsgId,
		{ source: string; kind: string; controller: AbortController }
	>();
	const memo = createRefMemo<LocalAid>((kind) => kind);

	// MessageBody observes array identity. A fresh array on every render would
	// restart the body effect and re-stamp the annotation badges.
	function activeKinds(id: ChatMsgId, offered: LocalAid[]) {
		return memo(
			id,
			(pins.get(id) ?? []).filter((kind) => offered.includes(kind))
		);
	}

	function pin(id: ChatMsgId, kind: LocalAid) {
		const kinds = pins.get(id) ?? [];
		if (!kinds.includes(kind)) pins.set(id, [...kinds, kind]);
	}

	function unpin(id: ChatMsgId, kind: LocalAid) {
		const kinds = pins.get(id);
		if (!kinds?.includes(kind)) return;
		const kept = kinds.filter((k) => k !== kind);
		if (kept.length) pins.set(id, kept);
		else pins.delete(id);
	}

	function toggle(msg: Source, kind: LocalAid, replyCode: string | null) {
		const offered = offeredLocalAids(aidDisplayText(msg.content), replyCode);
		const action = toggleSingleAid(offered, pins.get(msg.id) ?? [], kind);
		if (!action) return false;
		if (action === "pin") pin(msg.id, kind);
		else unpin(msg.id, kind);
		return true;
	}

	function setLoading(id: ChatMsgId, busy: boolean) {
		if (busy) loading.add(id);
		else loading.delete(id);
	}

	function failed(id: ChatMsgId, reason?: string) {
		// Only furigana uses the asynchronous dictionary worker.
		if (!pins.get(id)?.includes("furigana")) return;
		unpin(id, "furigana");
		host.localError(aidFailureToast(reason));
	}

	function modelText(msg: Source | undefined): string | null {
		if (!msg) return null;
		const reading = readings.get(msg.id);
		return reading?.pinned && reading.source === msg.content
			? reading.text
			: null;
	}

	function unpinModel(id: ChatMsgId) {
		const reading = readings.get(id);
		if (reading?.pinned) readings.set(id, { ...reading, pinned: false });
	}

	function invalidateModel(id: ChatMsgId) {
		pending.get(id)?.controller.abort();
		pending.delete(id);
		readings.delete(id);
	}

	async function pinModel({ id, content }: Source, kind: string) {
		// A replacement can keep its message ID. Cache hits and pending work
		// must match the text that was actually sent for vocalization.
		const cached = readings.get(id);
		if (cached?.source === content && cached.kind === kind) {
			if (!cached.pinned) readings.set(id, { ...cached, pinned: true });
			return;
		}
		const prior = pending.get(id);
		if (prior?.source === content && prior.kind === kind) return;
		invalidateModel(id);
		const controller = new AbortController();
		const { signal } = controller;
		pending.set(id, { source: content, kind, controller });
		try {
			const provider = await host.provider();
			if (signal.aborted) return;
			if (!provider) return host.missingKey();
			host.modelError(null);

			// Send only the Arabic lines and restore the surrounding prose.
			const full = aidDisplayText(content);
			const targets = aidTargetLines(full);
			const { input, partial } = selectAidInput(full, targets);
			const result = await runModelAid(provider, kind, input, signal);
			if (signal.aborted) return;
			const text = partial
				? (spliceAidResult(full, targets, result) ?? result)
				: result;
			readings.set(id, { source: content, kind, text, pinned: true });
		} catch (error) {
			if (!signal.aborted) host.modelError(errorMessage(error));
		} finally {
			if (pending.get(id)?.controller === controller) pending.delete(id);
		}
	}

	function destroy() {
		for (const { controller } of pending.values()) controller.abort();
		pending.clear();
	}

	return {
		activeKinds,
		pin,
		unpin,
		toggle,
		setLoading,
		failed,
		loading: (id: ChatMsgId) => loading.has(id),
		vocalizing: (id: ChatMsgId) => pending.has(id),
		modelText,
		unpinModel,
		pinModel,
		destroy
	};
}
export type MessageAids = ReturnType<typeof createMessageAids>;
