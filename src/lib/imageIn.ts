/**
 * Pictures a keyboard commits on Android (ImageInsert.kt hands them to
 * `window.__ccezImagesIn` as base64): turned back into files the
 * composer attaches like picked ones. Pure; malformed items drop.
 */

export interface NativeImage {
	name: string;
	type: string;
	/** The picture's bytes, base64. */
	data: string;
}

export function filesFromNative(items: unknown): File[] {
	if (!Array.isArray(items)) return [];
	const files: File[] = [];
	for (const item of items as Partial<NativeImage>[]) {
		if (
			typeof item?.data !== "string" ||
			typeof item.type !== "string" ||
			!item.type.startsWith("image/")
		)
			continue;
		let bin: string;
		try {
			bin = atob(item.data);
		} catch {
			continue;
		}
		if (bin.length === 0) continue;
		const bytes = new Uint8Array(bin.length);
		for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
		const name =
			typeof item.name === "string" && item.name ? item.name : "image";
		files.push(new File([bytes], name, { type: item.type }));
	}
	return files;
}
