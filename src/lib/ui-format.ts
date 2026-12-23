/** Default English formatter for pure label builders. A UI caller can
 * pass ui instead to translate the complete phrase before substitution. */
export function formatText(text: string, ...values: unknown[]): string {
	// One pass: values can themselves contain dollar signs or placeholders.
	return values.length
		? text.replace(/\{(\d+)\}/g, (token, index: string) =>
				Number(index) < values.length ? String(values[Number(index)]) : token
			)
		: text;
}
