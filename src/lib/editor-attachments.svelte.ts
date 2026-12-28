import {
	FILE_MARKER,
	IMAGE_MARKER,
	attachmentImageBlobsAt,
	clipboardPngBlob,
	countMarkers,
	countPasteSlots,
	fileMarkerInsert,
	fileToAttachment,
	imageMarkerInsert,
	isPastedTextAttachment,
	makePastedTextAttachment,
	pastedMarkerInsert,
	pastedTextsAt,
	stripAttachmentMarkers,
	stripPastedMarkers,
	syncTagRemovals,
	writePastedTextAt,
	type Attachment
} from "./attachments";
import { caretAfterPaste, type RemovedMarkerTags } from "./editorPaste";
import { errorMessage } from "./errors";
import type { PromptEditor } from "./textarea-editor";

export interface AttachmentFeedback {
	clearError: () => void;
	error: (message: string) => void;
}

function counts(text: string) {
	return {
		markers: countMarkers(text),
		fileMarkers: countMarkers(text, FILE_MARKER),
		pasted: countPasteSlots(text)
	};
}

/** One instance per editor. A tag and its attachment share an index
 * within their kind, even when images, files and text alternate. */
export function createEditorAttachments(
	editor: () => PromptEditor | null,
	feedback: AttachmentFeedback,
	convert = fileToAttachment
) {
	let list = $state<Attachment[]>([]);
	let busy = $state(0);
	let previous = counts("");
	let writing = false;
	let generation = 0;

	/** Replacing a draft invalidates reads even when it reopens the same message. */
	function reset(items: Attachment[] = [], text = "") {
		generation++;
		list = items;
		previous = counts(text);
	}

	/** A programmatic write changes both sides together. The editor calls
	 * onDocChange synchronously, so re-count once the write is complete. */
	function write(change: (ed: PromptEditor) => void) {
		const ed = editor();
		if (!ed) return;
		writing = true;
		try {
			change(ed);
		} finally {
			writing = false;
			previous = counts(ed.getText());
		}
	}

	function setText(text: string) {
		write((ed) => ed.setText(text));
	}

	function clear() {
		reset();
		const doc = editor()?.getText() ?? "";
		const tags = counts(doc);
		if (tags.markers || tags.fileMarkers || tags.pasted)
			setText(stripPastedMarkers(stripAttachmentMarkers(doc)));
	}

	function onDocChange(text: string, removed?: RemovedMarkerTags) {
		if (writing) return;
		const step = syncTagRemovals(list, text, removed, previous);
		previous = step.counts;
		if (step.cleared) {
			list = step.kept;
			feedback.clearError();
		}
	}

	/** Insert each tag with its file. A slow read must never attach to a
	 * different chat, nor surface its failure over a replacement draft. */
	async function addFiles(files: File[]) {
		const started = generation;
		feedback.clearError();
		busy++;
		try {
			for (const file of files) {
				let item: Attachment;
				try {
					item = await convert(file);
				} catch (error) {
					if (generation !== started) return;
					feedback.error(errorMessage(error));
					continue;
				}
				if (generation !== started) return;
				list = [...list, item];
				write((ed) => {
					const after = caretAfterPaste(ed.getPastes(), ed.selectionHead());
					const marker =
						item.kind === "image" ? imageMarkerInsert : fileMarkerInsert;
					ed.insertText(marker(ed.getText(), after));
				});
			}
		} finally {
			busy--;
		}
	}

	function addText(text: string) {
		write((ed) => {
			const item = makePastedTextAttachment(text);
			list = [...list, item];
			const after = caretAfterPaste(ed.getPastes(), ed.selectionHead());
			ed.insertText(
				pastedMarkerInsert(
					ed.getText(),
					item.text?.length ?? text.length,
					after
				)
			);
		});
	}

	/** Excise just the matching tag so other folded pastes stay folded. */
	function remove(id: string) {
		const at = list.findIndex((item) => item.id === id);
		const item = list[at];
		if (!item) return;
		const before = list.slice(0, at);
		list = list.filter((a) => a.id !== id);
		feedback.clearError();
		write((ed) => {
			if (isPastedTextAttachment(item)) {
				ed.excisePastedAt(before.filter(isPastedTextAttachment).length);
			} else {
				const sameKind = before.filter(
					(a) => a.kind === item.kind && !isPastedTextAttachment(a)
				);
				ed.exciseMarkerAt(
					item.kind === "image" ? IMAGE_MARKER : FILE_MARKER,
					sameKind.length
				);
			}
		});
	}

	const handlers = {
		onImagesPasted: (files: File[]) => void addFiles(files),
		// Resolve indexes before a cut removes the corresponding attachments.
		onCopyImageTags: async (indexes: number[]) => {
			const blobs = await attachmentImageBlobsAt(list, indexes);
			return Promise.all(blobs.map((blob) => clipboardPngBlob(blob)));
		},
		onCopyPastedTexts: (indexes: number[]) => pastedTextsAt(list, indexes),
		onPasteSlotCollapsed(index: number, inner: string) {
			list = writePastedTextAt(list, index, inner);
		},
		onDocChange
	};

	return {
		get list() {
			return list;
		},
		get busy() {
			return busy;
		},
		reset,
		setText,
		clear,
		addFiles,
		addText,
		remove,
		handlers
	};
}
