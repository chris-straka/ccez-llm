import { ui } from "./ui.svelte";
import { SvelteSet } from "svelte/reactivity";
import { annRefsFor, withAnnotations } from "./annotation-block";
import { seedAnnotationsFromRefs, type Annotation } from "./annotations";
import { splicePastedText } from "./attachments";
import {
	activeChat,
	editMessageContent,
	type ChatMsg,
	type ChatState
} from "./chat";
import {
	createEditorAttachments,
	type AttachmentFeedback
} from "./editor-attachments.svelte";
import { bakeEditedMessage } from "./editorPaste";
import { commitEditTarget } from "./submit";
import { createTextareaEditor, type PromptEditor } from "./textarea-editor";

interface InlineActions {
	commit: () => void;
	cancel: () => void;
	hopOut: () => void;
}

/** The inline draft owns its editor, attachments and annotation references.
 * The composer stays independent even if its Send button commits the edit. */
export function createInlineEditor(
	actions: InlineActions,
	feedback: AttachmentFeedback
) {
	let editor: PromptEditor | null = null;
	const files = createEditorAttachments(() => editor, feedback);
	let draft = $state.raw<{
		id: ChatMsg["id"];
		text: string;
		seedIds: ReadonlySet<Annotation["id"]>;
	} | null>(null);

	function begin(message: ChatMsg) {
		const refs = annRefsFor(message.content);
		const seeds = refs ? seedAnnotationsFromRefs(message.id, refs.refs) : [];
		const text = refs?.text ?? message.content;
		editor = null;
		files.reset([...(message.attachments ?? [])], text);
		draft = {
			id: message.id,
			text,
			seedIds: new SvelteSet(seeds.map((a) => a.id))
		};
		return seeds;
	}

	function clear() {
		draft = null;
		editor = null;
		files.reset();
	}

	/** Return the original question for the pending-reply check. Rebuild
	 * context from surviving references only. Other notes stay private. */
	function save(
		state: ChatState,
		annotations: readonly Annotation[]
	): ChatMsg | null {
		const current = draft;
		if (!current) return null;
		const { messages } = activeChat(state);
		const index = commitEditTarget(messages, current.id);
		const before = index === null ? undefined : messages[index];
		if (!before) return null;
		const { stored, folds } = bakeEditedMessage(
			splicePastedText(editor?.getText() ?? current.text, []),
			editor?.getPastes() ?? [],
			files.list.filter((a) => a.kind === "image").length,
			current.text,
			before.pasteFolds
		);
		const content = withAnnotations(
			stored,
			annotations.filter((a) => current.seedIds.has(a.id))
		);
		editMessageContent(state, current.id, content, {
			attachments: files.list,
			pasteFolds: folds
		});
		return before;
	}

	function insideRow(box: Element, target: Element) {
		return box.contains(target) || box.closest("article")?.contains(target);
	}

	function mount(node: HTMLElement) {
		const current = draft;
		if (!current) return { destroy() {} };
		let hopping = false;
		const mounted = createTextareaEditor(node, {
			...files.handlers,
			ariaLabel: ui("Edit message"),
			initialDoc: current.text,
			onImagesPasted: (items) => {
				if (editor === mounted) files.handlers.onImagesPasted(items);
			},
			onSubmit: () => {
				if (editor === mounted) actions.commit();
			},
			onHopOut() {
				hopping = true;
				try {
					mounted.blur();
				} finally {
					hopping = false;
				}
				actions.hopOut();
			}
		});
		editor = mounted;
		mounted.setPlaceholder("");
		mounted.focus();
		const box = node.closest<HTMLElement>(".msg-edit") ?? node;
		// Hover can blur the textarea without a new focus target. Only an
		// actual focus move or outside press should discard the draft.
		function focusOut(event: FocusEvent) {
			if (editor !== mounted || hopping) return;
			const next = event.relatedTarget;
			if (!next || next === document.body) return;
			if (
				next instanceof Element &&
				(insideRow(box, next) || next.closest("[data-commit-edit]"))
			)
				return;
			actions.cancel();
		}
		function outside(event: PointerEvent) {
			const target = event.target;
			if (editor !== mounted || !(target instanceof Element)) return;
			if (insideRow(box, target) || target.closest(".prompt")) return;
			actions.cancel();
		}
		box.addEventListener("focusout", focusOut);
		window.addEventListener("pointerdown", outside, true);
		return {
			destroy() {
				box.removeEventListener("focusout", focusOut);
				window.removeEventListener("pointerdown", outside, true);
				if (editor === mounted) editor = null;
				mounted.destroy();
			}
		};
	}

	return {
		get id() {
			return draft?.id ?? null;
		},
		begin,
		clear,
		save,
		mount,
		pasteImages(filesIn: File[]) {
			if (draft) files.handlers.onImagesPasted(filesIn);
		}
	};
}
