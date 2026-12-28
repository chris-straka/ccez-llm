/** Search dialog state shared by the controller and its read-only view. */
import type { SearchHit } from "./chatSearch";

export interface PaletteState {
	open: boolean;
	query: string;
	hits: SearchHit[];
	busy: boolean;
	cursor: number;
}

/** Fresh palette: closed, cleared, idle, cursor at the top. */
export function emptyPalette(): PaletteState {
	return { open: false, query: "", hits: [], busy: false, cursor: 0 };
}
