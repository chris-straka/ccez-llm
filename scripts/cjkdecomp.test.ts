import { describe, expect, it } from "vitest";
import { parseRecord, resolveLevel, type DecompTable } from "./cjkdecomp";

const SAMPLE = [
	"好:a(女,子)",
	"国:s(囗,玉)",
	"林:ra(木)",
	"森:r3tr(木)",
	"川:r3a(㇑)",
	"門:rrefr(𠁣)",
	"心:d/o(𠁼,㇃)",
	"漢:a(氵,37060)",
	"37060:d(廿,99970)",
	"99970:d/m(中,夫)",
	"木:wb(十,八)"
];

function sampleTable(): DecompTable {
	const t: DecompTable = new Map();
	for (const line of SAMPLE) {
		const rec = parseRecord(line);
		if (rec !== null) t.set(rec.char, rec);
	}
	return t;
}

describe("resolveLevel", () => {
	it("resolves numeric intermediates but keeps real chars atomic", () => {
		const t = sampleTable();
		expect(resolveLevel(t, "漢")).toEqual(["氵", "廿", "中", "夫"]);
		expect(resolveLevel(t, "好")).toEqual(["女", "子"]);
	});
});
