/**
 * CSV download in the browser. Cells are quoted when needed and the file
 * starts with a byte-order mark so Excel opens accented names correctly.
 */
export type CsvCell = string | number | boolean | null | undefined | Date;

/**
 * Text that starts with = + - @ (or a tab / carriage return) is read by Excel
 * as a formula, so a name like =HYPERLINK(...) typed into the app could run
 * when staff open the export. Such text gets a leading apostrophe, which
 * Excel shows as plain text. Real numbers are left alone.
 */
export function neutralizeFormula(text: string): string {
	return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

function cell(value: CsvCell): string {
	if (value === null || value === undefined) return '';
	const text =
		value instanceof Date
			? value.toISOString()
			: typeof value === 'string'
				? neutralizeFormula(value)
				: String(value);
	return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(header: string[], rows: CsvCell[][]): string {
	return [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
}

export function downloadCsv(filename: string, header: string[], rows: CsvCell[][]): void {
	const blob = new Blob(['\uFEFF' + toCsv(header, rows)], { type: 'text/csv;charset=utf-8' });
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = filename;
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}
