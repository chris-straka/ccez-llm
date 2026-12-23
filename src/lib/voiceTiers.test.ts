import { describe, it, expect } from "vitest";
import { autoVoiceForLang } from "./voiceTiers";
import type { NativeVoice } from "./nativeTts";

const voice = (
	id: string,
	lang: string,
	quality: number,
	name?: string
): NativeVoice => ({
	id,
	name: name ?? id.split(".").pop() ?? id,
	lang,
	quality
});

describe("autoVoiceForLang", () => {
	const jamie = voice(
		"com.apple.voice.premium.en-GB.Malcolm",
		"en-GB",
		3,
		"Jamie"
	);
	const zoe = voice("com.apple.voice.enhanced.en-US.Zoe", "en-US", 2, "Zoe");
	const sam = voice(
		"com.apple.voice.compact.en-US.Samantha",
		"en-US",
		1,
		"Samantha"
	);
	const voices = [sam, zoe, jamie];

	it("picks best installed otherwise: exact locale, then quality", () => {
		// Jamie is premium but en-GB: Zoe's exact en-US wins the +10.
		expect(autoVoiceForLang(voices, "en-US", null)).toMatchObject({
			name: "Zoe",
			tier: "enhanced"
		});
		// Nothing installed for French: no resolution.
		expect(autoVoiceForLang(voices, "fr-FR", null)).toBeNull();
		expect(autoVoiceForLang([], "en-US", null)).toBeNull();
	});
});
