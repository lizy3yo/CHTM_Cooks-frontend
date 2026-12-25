import { getBackupTable } from '$lib/api/systemData';
import { saveWorkbook } from '$lib/utils/brandedExcel';

/** Excel allows 32,767 characters in a cell. */
const MAX_CELL = 32_000;

/** `borrow_request_items` → `Borrow request items` (sheet names: 31 characters at most). */
function sheetName(table: string): string {
	const words = table.replace(/_/g, ' ');
	return (words[0].toUpperCase() + words.slice(1)).slice(0, 31);
}

/**
 * One workbook with everything a reset clears, one sheet per table, for the
 * lab's own records. It cannot be loaded back into the app.
 */
export async function downloadSystemBackup(tables: string[], onProgress: (done: number, of: number) => void): Promise<void> {
	const mod: any = await import('exceljs');
	const ExcelJS = mod.default ?? mod;
	const wb = new ExcelJS.Workbook();
	wb.creator = 'CHTM-Cooks System';
	wb.created = new Date();

	let done = 0;
	for (const table of tables) {
		onProgress(done, tables.length);
		const rows = await getBackupTable(table);
		const sheet = wb.addWorksheet(sheetName(table), { views: [{ state: 'frozen', ySplit: 1 }] });
		if (rows.length === 0) {
			sheet.addRow(['No records']);
		} else {
			const columns = Object.keys(rows[0]);
			sheet.columns = columns.map((key) => ({ header: key.replace(/_/g, ' '), key, width: key === 'id' ? 8 : 22 }));
			sheet.getRow(1).font = { bold: true };
			for (const row of rows) {
				sheet.addRow(columns.map((c) => (typeof row[c] === 'string' ? (row[c] as string).slice(0, MAX_CELL) : row[c])));
			}
		}
		done++;
	}
	onProgress(done, tables.length);

	const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
	await saveWorkbook(wb, `chtm-cooks-backup-${day}.xlsx`);
}
