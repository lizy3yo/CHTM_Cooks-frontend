/**
 * Reads a file's first bytes to tell what it really is. The MIME type a
 * browser sends is whatever the uploader says, so uploads are checked
 * against the content instead.
 */
export type SniffedType = 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp' | 'image/avif' | 'application/pdf';

export async function sniffFileType(file: Blob): Promise<SniffedType | null> {
	const b = new Uint8Array(await file.slice(0, 32).arrayBuffer());
	const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));

	if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
	if (b[0] === 0x89 && ascii(1, 4) === 'PNG') return 'image/png';
	if (ascii(0, 4) === 'GIF8') return 'image/gif';
	if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
	if (ascii(4, 8) === 'ftyp' && ['avif', 'avis'].includes(ascii(8, 12))) return 'image/avif';
	if (ascii(0, 5) === '%PDF-') return 'application/pdf';
	return null;
}
