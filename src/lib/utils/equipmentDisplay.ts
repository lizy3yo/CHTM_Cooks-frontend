/**
 * How equipment names and sizes read on the student catalog.
 *
 * The inventory stores names in capitals ("BAKING PAN ROUND") and sizes as
 * typed (`10"X3"`, `10"x2`, `PLASTIC`). Students read them as
 * "Baking Pan Round" and 10″ × 3″. The stored values are never changed.
 */

const SMALL_WORDS = new Set(['and', 'or', 'of', 'with', 'for', 'the', 'a', 'an', 'in', 'on', 'to']);

/** "BAKING PAN ROUND" → "Baking Pan Round" (small joining words stay lower case). */
export function equipmentName(name: string | null | undefined): string {
	const words = String(name ?? '').toLowerCase().replace(/\s+/g, ' ').trim().split(' ');
	return words
		.map((w, i) => (i > 0 && SMALL_WORDS.has(w) ? w : w.replace(/(^|[-/(])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase())))
		.join(' ');
}

/**
 * `10"X3"` → 10″ × 3″, `12"X1 1/2"` → 12″ × 1 1/2″, `8` → 8″, `PLASTIC` → Plastic.
 * Returns '' when there is no size.
 */
export function sizeLabel(spec: string | null | undefined): string {
	const s = String(spec ?? '').trim();
	if (!s) return '';
	if (!/\d/.test(s)) return equipmentName(s);
	const clean = s.replace(/\s*inch(es)?\b\.?/gi, '').replace(/[“”"]/g, '″').trim();
	const parts = clean.split(/\s*[xX×]\s*/).filter(Boolean);
	const inch = (p: string) => (/″$/.test(p) || !/\d$/.test(p) ? p : `${p}″`);
	if (parts.length > 1) return parts.map(inch).join(' × ');
	return /^\d+(\.\d+)?(\s+\d+\/\d+)?$/.test(clean) ? `${clean}″` : clean;
}

/** The line under an equipment's name: its size, then its category (`10″ × 3″ · Tools`). */
export function sizeAndCategory(spec: string | null | undefined, category?: string | null): string {
	return [sizeLabel(spec), category && category !== 'All Items' ? category : ''].filter(Boolean).join(' · ');
}

/** Sizes of one kind of equipment share a card: items with the same name. */
export function equipmentGroupKey(name: string | null | undefined): string {
	return String(name ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
}
