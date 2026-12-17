/**
 * Item photos are stored as full-size Cloudinary originals. Cards and
 * thumbnails ask Cloudinary for a copy sized to how they are shown, in the
 * best format the browser takes (WebP/AVIF): about a fifth of the bytes.
 *
 * Other URLs (and ones that already carry a transformation) are returned
 * unchanged.
 */
const UPLOAD_MARKER = '/image/upload/';

export function sizedItemImage(url: string | null | undefined, width: number): string {
	if (!url) return '';
	if (!url.includes('res.cloudinary.com') || !url.includes(UPLOAD_MARKER)) return url;

	const [base, rest] = url.split(UPLOAD_MARKER, 2);
	// Already transformed (first path segment is not the version or folder).
	if (/^[a-z]{1,3}_[^/]*\//.test(rest)) return url;

	// Retina screens: twice the shown width, capped.
	const w = Math.min(Math.round(width * 2), 1200);
	return `${base}${UPLOAD_MARKER}f_auto,q_auto,c_limit,w_${w}/${rest}`;
}

/** Cards in the first rows are on screen at load: fetch them at once. */
export const EAGER_IMAGE_COUNT = 4;
