import { caretOffsetInBlock, nodeAtBlockOffset } from "./caret";
import { sentenceBounds, wordBoundsAt } from "./reading";
import { textBlockAtPoint } from "./selTint";

/** Multi-tap selection works across formatting boundaries. Convert the
 * caret to a block offset for segmentation and back to DOM endpoints.
 * A failed lookup leaves the browser's selection alone. */
function selectSpanAtPoint(
	clientX: number,
	clientY: number,
	spanFor: (text: string, caret: number) => [number, number] | null
): boolean {
	const found = textBlockAtPoint(clientX, clientY);
	const selection = window.getSelection();
	if (!found || !selection) return false;
	const text = found.block.textContent ?? "";
	const caret = caretOffsetInBlock(
		document,
		found.block,
		found.range.startContainer,
		found.range.startOffset
	);
	const span = spanFor(text, caret);
	if (!span) return false;
	const [start, end] = span;
	if (end <= start) return false;
	const anchor = nodeAtBlockOffset(document, found.block, start);
	const focus = nodeAtBlockOffset(document, found.block, end);
	if (!anchor || !focus) return false;
	try {
		selection.setBaseAndExtent(
			anchor.node,
			anchor.offset,
			focus.node,
			focus.offset
		);
	} catch {
		return false;
	}
	return !selection.isCollapsed;
}

export function selectSentenceAtPoint(x: number, y: number): boolean {
	return selectSpanAtPoint(x, y, sentenceBounds);
}

export function selectWordAtPoint(x: number, y: number): boolean {
	return selectSpanAtPoint(x, y, wordBoundsAt);
}

/** Quadruple-tap: select the whole paragraph block. */
export function selectParagraphAtPoint(
	clientX: number,
	clientY: number
): boolean {
	const found = textBlockAtPoint(clientX, clientY);
	const selection = window.getSelection();
	if (!found || !selection) return false;
	try {
		const range = document.createRange();
		range.selectNodeContents(found.block);
		selection.removeAllRanges();
		selection.addRange(range);
	} catch {
		return false;
	}
	return !selection.isCollapsed;
}
