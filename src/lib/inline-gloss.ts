import type { AnnotationMark } from "./annotations";
import { quoteTextNodes } from "./annotations-stamp";
import { wordContext } from "./ann-repeats";
import { locateQuote } from "./quote-match";
import { stackBadges } from "./badge-stack";

/** Gloss text lives in a CSS label, outside the quote, copy and speech text.
 * Reserve space on the anchor's line only. Re-measure after reflow. */
export function placeLookups(
	root: HTMLElement,
	marks: readonly AnnotationMark[]
) {
	const badges = [...root.querySelectorAll<HTMLElement>("[data-ann-badge]")];
	if (!badges.length) return;
	if (!marks.some((m) => m.gloss)) return stackBadges(badges);
	const nodes = quoteTextNodes(root);
	const texts = nodes.map((n) => n.data);
	const plain: HTMLElement[] = [];
	const labels = [];
	for (const button of badges) {
		const mark = marks.find((m) => m.id === button.dataset.annBadge);
		const word = mark?.gloss && locateQuote(texts, mark.quote, mark.at);
		if (!mark || !word) {
			plain.push(button);
			continue;
		}
		const { meaning, spans } = wordContext(texts, mark, word);
		if (!meaning) {
			plain.push(button);
			continue;
		}
		const label = meaning.split(/\n|; | — /u)[0]?.trim() || meaning;
		button.dataset.gloss = label;
		button.setAttribute("aria-label", mark.quote + " — " + meaning);
		if (button.textContent) button.textContent = "";
		const span = spans.length === 1 ? spans[0] : word;
		const range = root.ownerDocument.createRange();
		if (!span) continue;
		range.setStart(nodes[span.startNode]!, span.startOffset);
		range.setEnd(nodes[span.endNode]!, span.endOffset);
		// Measure the absolute positioning origin itself. At a line
		// break the inline span may also report an empty fragment on
		// the following line.
		button.style.left = "0px";
		button.style.removeProperty("max-width");
		labels.push({ button, range });
	}
	stackBadges(plain);
	const bounds = root.getBoundingClientRect();
	const fixed = plain.map((b) => b.getBoundingClientRect());
	const row = labels.map(({ button, range }) => {
		const anchor = button.getBoundingClientRect();
		// A wrapped phrase belongs over the fragment on the tapped line.
		const boxes = [...range.getClientRects()].filter(
			(r) => r.width && Math.abs(r.top - anchor.bottom) < r.height / 2
		);
		const center = boxes.length
			? (Math.min(...boxes.map((r) => r.left)) +
					Math.max(...boxes.map((r) => r.right))) /
				2
			: anchor.left;
		const cell = button.closest("td,th")?.getBoundingClientRect() ?? bounds;
		return { button, center, anchor, cell };
	});
	for (const { button, center, anchor, cell } of row) {
		let left = Math.max(bounds.left, cell.left) + 2,
			right = Math.min(bounds.right, cell.right) - 2;
		for (const other of row) {
			if (
				other.button === button ||
				Math.abs(other.anchor.top - anchor.top) > anchor.height / 2
			)
				continue;
			const mid = (other.center + center) / 2;
			if (other.center < center) left = Math.max(left, mid + 2);
			else right = Math.min(right, mid - 2);
		}
		for (const box of fixed) {
			if (box.bottom < anchor.top - anchor.height || box.top > anchor.top)
				continue;
			if (box.left >= center) right = Math.min(right, box.left - 2);
			else left = Math.max(left, box.right + 2);
		}
		const room = Math.max(0, right - left);
		const width = Math.min(room, anchor.width);
		const x = Math.max(left, Math.min(right - width, center - width / 2));
		button.style.maxWidth = room + "px";
		button.style.left = x - anchor.left + "px";
	}
}
