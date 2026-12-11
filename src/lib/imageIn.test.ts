import { describe, expect, it } from "vitest";
import { filesFromNative } from "./imageIn";

describe("filesFromNative", () => {
	it("turns a keyboard's picture back into a file", async () => {
		const png = [0x89, 0x50, 0x4e, 0x47];
		const files = filesFromNative([
			{
				name: "image-1.png",
				type: "image/png",
				data: btoa(String.fromCharCode(...png))
			}
		]);
		expect(files).toHaveLength(1);
		expect(files[0]!.name).toBe("image-1.png");
		expect(files[0]!.type).toBe("image/png");
		expect([...new Uint8Array(await files[0]!.arrayBuffer())]).toEqual(png);
	});
	it("drops what isn't a picture", () => {
		expect(filesFromNative(null)).toEqual([]);
		expect(
			filesFromNative([
				{ name: "a.txt", type: "text/plain", data: btoa("hi") },
				{ name: "b.png", type: "image/png", data: "%%%" },
				{ name: "c.png", type: "image/png", data: "" }
			])
		).toEqual([]);
	});
});
