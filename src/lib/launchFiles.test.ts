import { describe, it, expect } from "vitest";
import {
	consumeLaunchFiles,
	splitLaunchFiles,
	type LaunchParamsLike,
	type LaunchQueueLike
} from "./launchFiles";

function textFile(name: string, content = "x"): File {
	return new File([content], name, { type: "text/plain" });
}

describe("launchQueue intake", () => {
	it("resolves handles to files and skips unreadable ones", async () => {
		let consumer!: (params: LaunchParamsLike) => void;
		const queue: LaunchQueueLike = {
			setConsumer: (callback) => {
				consumer = callback;
			}
		};
		const seen: File[][] = [];
		expect(
			consumeLaunchFiles(queue, (files) => {
				seen.push(files);
			})
		).toBe(true);
		const good = textFile("notes.md", "hello");
		consumer({
			files: [
				{ getFile: async () => good },
				{
					getFile: async () => {
						throw new Error("locked");
					}
				}
			]
		});
		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(seen).toEqual([[good]]);
	});
});
describe("markdown filename split", () => {
	it("routes markdown to the composer and the rest to attachments", () => {
		const md = textFile("notes.md");
		const upper = textFile("UPPER.MARKDOWN");
		const png = new File(["x"], "shot.png", { type: "image/png" });
		expect(splitLaunchFiles([md, png, upper])).toEqual({
			markdown: [md, upper],
			rest: [png]
		});
	});
});
