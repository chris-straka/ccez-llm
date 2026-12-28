import type { BackFacts, BackLayer } from "./androidBack";

/** The reader and language picker handle their own keys before this point.
 * Escape gives desktop sidebars and the review drawer higher priority than
 * Android Back does. */
const ESCAPE_LAYERS = [
	"settings-sub",
	"shortcuts",
	"inspect",
	"chat-switcher",
	"palette",
	"find",
	"rename",
	"chats",
	"capture",
	"capture-menu",
	"review",
	"refs",
	"tags",
	"answer",
	"news-pick",
	"edit"
] as const satisfies readonly BackLayer[];

export function escapeTarget(
	open: BackFacts,
	{ phone, inEditor }: { phone: boolean; inEditor: boolean }
) {
	for (const layer of ESCAPE_LAYERS) {
		if (!open[layer]) continue;
		if (layer === "chats" && phone) continue;
		// Clear the note or selected words before leaving a news story.
		if (layer === "news-pick" && (open.note || open.selection)) continue;
		return layer;
	}
	return inEditor ? "composer" : "background";
}
