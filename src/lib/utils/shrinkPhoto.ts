/**
 * The hosted site refuses requests over about 4.5 MB, and a photo straight from
 * a phone is often bigger. Photos above the target are redrawn smaller before
 * they are sent; anything already small enough is sent untouched.
 */
const TARGET_BYTES = 3.5 * 1024 * 1024;
const LONGEST_SIDE = 2400;

/** The largest file that can be sent as it is (a PDF cannot be shrunk). */
export const MAX_PLAIN_FILE_BYTES = 4 * 1024 * 1024;

/** The largest photo worth trying to shrink. */
export const MAX_PHOTO_BYTES = 25 * 1024 * 1024;

export async function shrinkPhoto(file: File): Promise<File> {
	if (file.size <= TARGET_BYTES || !file.type.startsWith('image/')) return file;

	let bitmap: ImageBitmap;
	try {
		bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
	} catch {
		// Not a readable picture: the server gives the reason.
		return file;
	}

	try {
		// A PNG may be see-through, which JPEG cannot keep.
		const type = file.type === 'image/png' ? 'image/webp' : 'image/jpeg';
		let side = LONGEST_SIDE;

		for (let attempt = 0; attempt < 4; attempt++) {
			const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
			const canvas = document.createElement('canvas');
			canvas.width = Math.max(1, Math.round(bitmap.width * scale));
			canvas.height = Math.max(1, Math.round(bitmap.height * scale));
			const context = canvas.getContext('2d');
			if (!context) return file;
			context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

			const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.86));
			// A browser that cannot write WebP answers with a PNG; its real type is kept.
			if (blob && blob.size <= TARGET_BYTES) {
				const name = file.name.replace(/\.[^.]+$/, '') + '.' + (blob.type.split('/')[1] ?? 'jpg').replace('jpeg', 'jpg');
				return new File([blob], name, { type: blob.type });
			}
			side = Math.round(side * 0.7);
		}
		return file;
	} finally {
		bitmap.close();
	}
}
