import { describe, it, expect } from "vitest";
import { identifyLangOffline, identifyLangShort } from "./langId";

describe("identifyLangOffline", () => {
	it("resolves non-Latin scripts without statistics", () => {
		expect(identifyLangOffline("日本語を勉強しています")).toBe("ja-JP");
		expect(identifyLangOffline("我正在学习中文")).toBe("zh-CN");
		expect(identifyLangOffline("，。！")).toBe(null);
	});

	it("tells French from English on Latin samples", () => {
		const french =
			"Les enfants jouent dans le jardin avec leurs amis pour fêter la fin de lannée";
		const english =
			"The children have played with their friends and they would come back from there";
		expect(identifyLangOffline(french)).toBe("fr-FR");
		expect(identifyLangOffline(english)).toBe("en-US");
	});
});

describe("identifyLangShort", () => {
	it("reads Spanish, Italian, Portuguese, Dutch shorts", () => {
		expect(identifyLangShort("¿Dónde está la biblioteca")).toBe("es-ES");
		expect(identifyLangShort("è un bel giorno")).toBe("it-IT");
		expect(identifyLangShort("não sei onde é")).toBe("pt-PT");
		expect(identifyLangShort("ik zie je morgen")).toBe("nl-NL");
	});

	it("stays null on scoreless or contested fragments", () => {
		expect(identifyLangShort("")).toBe(null);
		expect(identifyLangShort("qwerty asdf")).toBe(null);
		expect(identifyLangShort("miteinander")).toBe(null);
		expect(identifyLangShort("tief = deep / deeply")).toBe(null);
		// Shared-only ties stay null: every hit votes two lists.
		expect(identifyLangShort("un una")).toBe(null);
	});
});
