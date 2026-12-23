import { describe, expect, it } from "vitest";
import {
	AffixCounts,
	paradigmStem,
	splitForm,
	tagKey,
	wordMorphemes,
	type FormSplit
} from "./dict-morph";

type Cell = { form: string; tags: string[] };

const PRES = ["present", "indicative"];
/** A regular -ar verb's present and its gerund, Wiktionary-style tags. */
function arVerb(stem: string): Cell[] {
	return [
		{ form: `${stem}ar`, tags: ["infinitive"] },
		{ form: `${stem}o`, tags: [...PRES, "first-person", "singular"] },
		{ form: `${stem}as`, tags: [...PRES, "second-person", "singular"] },
		{ form: `${stem}a`, tags: [...PRES, "third-person", "singular"] },
		{ form: `${stem}amos`, tags: [...PRES, "first-person", "plural"] },
		{ form: `${stem}an`, tags: [...PRES, "third-person", "plural"] },
		{ form: `${stem}ando`, tags: ["gerund"] }
	];
}

/** A German weak verb's present, past and participle. */
function weakVerb(stem: string): Cell[] {
	return [
		{ form: `${stem}en`, tags: ["infinitive"] },
		{ form: `${stem}e`, tags: [...PRES, "first-person", "singular"] },
		{ form: `${stem}st`, tags: [...PRES, "second-person", "singular"] },
		{ form: `${stem}t`, tags: [...PRES, "third-person", "singular"] },
		{ form: `${stem}te`, tags: ["past", "first-person", "singular"] },
		{ form: `ge${stem}t`, tags: ["participle", "past"] }
	];
}

function counted(paradigms: Array<[string, string, Cell[]]>): AffixCounts {
	const counts = new AffixCounts();
	for (const [lemma, pos, cells] of paradigms)
		counts.observe(
			pos,
			paradigmStem(
				lemma,
				cells.map((c) => c.form)
			),
			cells
		);
	counts.settle();
	return counts;
}

const join = (s: FormSplit | null): string =>
	s ? [s.pre, s.stem, s.num, s.end].filter(Boolean).join(" + ") : "none";

describe("splitForm", () => {
	const es = counted(
		["habl", "cant", "bail", "tom", "llam"].map((s) => [
			`${s}ar`,
			"verb",
			arVerb(s)
		])
	);
	const k = (tags: string[]) => tagKey("verb", tags);

	it("splits around the paradigm's stem", () => {
		expect(
			join(
				splitForm(
					"hablamos",
					"hablar",
					"habl",
					k([...PRES, "first-person", "plural"]),
					es
				)
			)
		).toBe("habl + amos");
	});

	it("splits a stem-changed form on its tags' usual ending", () => {
		// pensar's table runs on pens- and piens-.
		expect(
			join(
				splitForm(
					"pienso",
					"pensar",
					"pens",
					k([...PRES, "first-person", "singular"]),
					es
				)
			)
		).toBe("piens + o");
	});

	it("leaves a form alone when what's left doesn't look like the stem", () => {
		const de = counted(
			["mach", "sag", "spiel", "kauf", "hol", "lern"].map((s) => [
				`${s}en`,
				"verb",
				weakVerb(s)
			])
		);
		expect(
			splitForm(
				"bin",
				"sein",
				null,
				tagKey("verb", [...PRES, "first-person", "singular"]),
				de
			)
		).toBeNull();
		expect(
			join(
				splitForm(
					"gestaltet",
					"gestalten",
					null,
					tagKey("verb", ["participle", "past"]),
					de
				)
			)
			// Its ge stays: staltet doesn't start with gestalten's g.
		).toBe("gestalte + t");
		// ge- is the participle's usual prefix; the ending is the
		// participle's.
		expect(
			join(
				splitForm(
					"gemacht",
					"machen",
					"mach",
					tagKey("verb", ["participle", "past"]),
					de
				)
			)
		).toBe("ge + mach + t");
	});
});

describe("wordMorphemes", () => {
	it("lines a compound's pieces up with its spelling", () => {
		expect(
			wordMorphemes("Krankenhaus", "noun", [
				{
					name: "affix",
					args: { "1": "de", "2": "Kranker", "3": "-en-", "4": "Haus" }
				}
			])
		).toEqual([
			["Krank", "Kranker", "core"],
			["en", "", "derive"],
			["haus", "Haus", "core"]
		]);
	});

	it("gives nothing when the pieces don't spell the word", () => {
		expect(
			wordMorphemes("Gebäude", "noun", [
				{ name: "affix", args: { "1": "de", "2": "ge-", "3": "bauen" } }
			])
		).toBeUndefined();
		expect(
			wordMorphemes("chien", "noun", [
				{ name: "inh", args: { "1": "fr", "2": "la", "3": "canis" } }
			])
		).toBeUndefined();
		expect(
			wordMorphemes("illegal", "adj", [
				{ name: "affix", args: { "1": "en", "2": "la:in-", "3": "legal" } }
			])
		).toBeUndefined();
	});
});
