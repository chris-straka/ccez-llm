import { errorMessage } from "./errors";
import {
	recognizeImageText,
	recognizeFallbackText,
	detectFallbackScript,
	ocrFallbackLangs,
	ocrLangsKey,
	keepBestRecognition,
	ocrRetryHint,
	visionSupports,
	OCR_RETRY_BELOW,
	friendlyOcrError,
	friendlyFallbackError,
	ocrSupported,
	type OcrResult
} from "./nativeOcr";

type Recognition =
	| { ok: true; text: string; confidence: number }
	| { ok: false; message: string };

/** Let the native recognizer try its multilingual default before narrowing
 * it to a hint. For attachments the detected script can also correct a
 * wrong fallback pack. Captures skip the extra script detector. */
export async function readImage(
	image: string,
	language: string | null,
	source: "attachment" | "capture"
): Promise<Recognition> {
	const native = (await ocrSupported()) && visionSupports(language);
	const packs = native ? null : ocrFallbackLangs(language);
	let result: OcrResult;
	try {
		result = packs
			? await recognizeFallbackText(image, packs)
			: await recognizeImageText(image, null);
	} catch (error) {
		const message = errorMessage(error);
		return {
			ok: false,
			message: packs
				? friendlyFallbackError(message)
				: friendlyOcrError(message)
		};
	}

	if (result.confidence < OCR_RETRY_BELOW) {
		try {
			if (!packs) {
				const retry = await recognizeImageText(image, ocrRetryHint(language));
				result = keepBestRecognition(result, retry);
			} else if (source === "attachment") {
				const detected = await detectFallbackScript(image);
				if (detected && ocrLangsKey(detected.langs) !== ocrLangsKey(packs)) {
					const retry = await recognizeFallbackText(image, detected.langs);
					result = keepBestRecognition(result, retry);
				}
			}
		} catch {
			// A failed optional pass must not throw away usable text.
		}
	}
	return { ok: true, text: result.text.trim(), confidence: result.confidence };
}
