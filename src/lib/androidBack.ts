/**
 * Android's back gesture closes what is open over the chat, topmost
 * first and one layer per press, before it ever closes the app (owner,
 * 2026-12-10: back on an open note closed the app). Pure: the page
 * snapshots its open layers into BackFacts, asks for the layer, and
 * closes it; with nothing open the system's back runs as before.
 */

/** Every layer a back press can close, topmost first. */
export const BACK_LAYERS = [
	"settings-sub",
	"inspect",
	"shortcuts",
	"chat-switcher",
	"palette",
	"find",
	"rename",
	"capture",
	"capture-menu",
	"answer",
	"note",
	"lang-menu",
	"selection",
	"review",
	"refs",
	"tags",
	"news-pick",
	"reader",
	"edit",
	"settings",
	"chats",
	// The empty chat's panels, under everything that can cover them.
	"listen",
	"news"
] as const;

export type BackLayer = (typeof BACK_LAYERS)[number];

/** Which layers are open right now (true = open). */
export type BackFacts = Partial<Record<BackLayer, boolean>>;

/** The layer one back press closes, or null when nothing is open. */
export function backLayer(facts: BackFacts): BackLayer | null {
	return BACK_LAYERS.find((layer) => facts[layer] === true) ?? null;
}
