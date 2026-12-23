import { describe, expect, it } from "vitest";
import { dictOutdated, dictTile } from "./dict-manager";

describe("dictTile", () => {
	const fr = { lang: "fr", name: "French", native: "Français" };
	const catalog = {
		fr: { bytes: 7_030_716, unpacked: 24_038_403, version: "1" }
	};

	it("marks a pack the release has a newer version of", () => {
		const old = [{ lang: "fr", version: "0", bytes: 20_000_000 }];
		expect(dictTile(fr, old, {}, catalog).state).toBe("outdated");
		expect(dictOutdated(old, catalog)).toEqual(["fr"]);
		expect(dictOutdated(old, null)).toEqual([]);
	});
});
