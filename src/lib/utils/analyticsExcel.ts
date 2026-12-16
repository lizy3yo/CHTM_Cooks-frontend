/**
 * Analytics report exports: a styled Excel workbook and a printable PDF.
 *
 * Both are built from ONE list of sections (analyticsSections), so the two
 * files always contain the same tables, and the export window's section
 * descriptions (EXPORT_SECTION_LIST) describe exactly what is in them.
 *
 * Excel uses the shared CHTM-branded layout from brandedExcel.ts (seals,
 * college header, meta box, pink band and header row). The PDF is a branded
 * print page the browser saves as PDF ("Save as PDF" in the print dialog).
 */
import type { AnalyticsReport } from '$lib/api/analyticsReports';
import { displayStatusKey } from '$lib/utils/statusDisplay';
import {
	buildBrandedSheet as buildSheet,
	fmtDate,
	loadBrandLogos,
	saveWorkbook,
	BRAND_LOGO_URLS,
	type SectionSpec
} from '$lib/utils/brandedExcel';

function fmtStatus(s?: string): string {
	return s ? displayStatusKey(s).replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : '';
}

/** What each export section contains. Shown in the export window. */
export const EXPORT_SECTION_LIST = [
	{ id: 'overview', label: 'Overview', description: 'Totals and return rate, requests by status, most borrowed items, overdue list' },
	{ id: 'borrowing', label: 'Borrowing', description: 'Requests per day, step times, by class and instructor, borrowers, every borrowed item' },
	{ id: 'inventory', label: 'Inventory', description: 'Reorder list, equipment value, damage rates, items not borrowed, movements, loss and damage, required items, variance, adjustments, donations' },
	{ id: 'students', label: 'Student Risk', description: 'Trust scores with risk tiers, and repeat offenders' },
	{ id: 'walk-in', label: 'Walk-in Transactions', description: 'Desk walk-in checkouts to students and guests' }
];

const hours = (h: number) => (!h ? '' : h < 48 ? `${Math.round(h * 10) / 10} hours` : `${Math.round((h / 24) * 10) / 10} days`);
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Every table of the selected sections, in order. */
export function analyticsSections(report: AnalyticsReport, rangeLabel: string, sections: string[]): SectionSpec[] {
	const want = (id: string) => !sections.length || sections.includes(id);
	const br = report.borrowRequests;
	const inv = report.inventory;
	const out: SectionSpec[] = [];
	const add = (s: SectionSpec) => out.push(s);

	if (want('overview')) {
		// Same basis as the Reports page: requests, not item lines.
		const total = br.statusBreakdown.reduce((s, i) => s + i.count, 0);
		const returned = br.statusBreakdown.find((s) => s.status === 'returned')?.count ?? 0;
		const rate = total > 0 ? Math.round((returned / total) * 100) : 0;
		const rows: (string | number)[][] = [
			['Total requests', total],
			['Return rate (%)', rate],
			['Overdue right now', br.overdueCount],
			['Avg items / request', br.borrowingAverages.avgItemsPerRequest],
			['Avg quantity / request', br.borrowingAverages.avgQuantityPerRequest]
		];
		for (const sb of br.statusBreakdown) rows.push([`Status: ${fmtStatus(sb.status)}`, sb.count]);
		add({ name: 'Overview', band: `OVERVIEW — ${rangeLabel}`, header: ['Metric', 'Value'], rows, widths: [30, 18] });
		add({ name: 'Most Borrowed', band: 'MOST BORROWED ITEMS', header: ['Item', 'Category', 'Times borrowed', 'Units'], rows: inv.mostBorrowedItems.map((i) => [i.name, i.category, i.borrowCount ?? i.totalBorrows ?? 0, i.totalQuantity]), widths: [30, 18, 16, 12] });
		add({ name: 'Overdue', band: 'OVERDUE RIGHT NOW', header: ['Borrower', 'Due', 'Days overdue', 'Items'], rows: br.overdueRequests.map((o) => [o.studentName, fmtDate(o.returnDate), Math.max(1, Math.ceil(o.daysOverdue)), o.itemCount]), widths: [26, 22, 14, 10] });
	}

	if (want('borrowing')) {
		add({ name: 'Requests per Day', band: 'REQUESTS PER DAY', header: ['Date', 'Requests'], rows: br.requestsOverTime.map((p) => [fmtDate(p.date), p.count]), widths: [20, 12] });
		const t = br.turnaround;
		const busiest = [...br.peakHeatmap].sort((a, b) => b.count - a.count).slice(0, 5);
		add({
			name: 'Step Times',
			band: 'HOW LONG EACH STEP TAKES (AVERAGE)',
			header: ['Step', 'Average'],
			rows: [
				['Waiting for approval', hours(t?.avgApprovalHours ?? 0) || 'No data'],
				['Approval to pickup', hours(t?.avgReleaseHours ?? 0) || 'No data'],
				['Kept by the student', hours(t?.avgReturnHours ?? 0) || 'No data'],
				...busiest.map((b, i) => [`Busiest time ${i + 1}`, `${DAYS[b.dayOfWeek - 1]} ${b.hour % 12 || 12}${b.hour < 12 ? 'am' : 'pm'} (${b.count} requests)`])
			],
			widths: [26, 30]
		});
		const groupRows = (rows: NonNullable<typeof br.byClass>) => rows.map((g) => [g.label, g.requests, g.units, g.late, g.damaged, g.missing]);
		add({ name: 'By Class', band: 'BY CLASS', header: ['Class', 'Requests', 'Units', 'Late', 'Damaged', 'Missing'], rows: groupRows(br.byClass ?? []), widths: [24, 12, 10, 10, 10, 10] });
		if ((br.byInstructor ?? []).length) {
			add({ name: 'By Instructor', band: 'BY INSTRUCTOR', header: ['Instructor', 'Requests', 'Units', 'Late', 'Damaged', 'Missing'], rows: groupRows(br.byInstructor ?? []), widths: [24, 12, 10, 10, 10, 10] });
		}
		add({ name: 'Borrowers', band: 'BORROWERS', header: ['Borrower', 'Email', 'Requests', 'Items'], rows: br.borrowers.map((b) => [b.studentName, b.studentEmail, b.requestCount, b.totalItems]), widths: [24, 28, 12, 10] });
		add({ name: 'Borrowing', band: 'BORROWED ITEMS', header: ['Item', 'Category', 'Borrower', 'Email', 'Qty', 'Date', 'Status'], rows: br.itemEntries.map((e) => [e.name, e.category, e.studentName, e.studentEmail, e.quantity, fmtDate(e.requestDate, true), fmtStatus(e.requestStatus)]), widths: [26, 16, 20, 24, 8, 20, 16] });
	}

	if (want('inventory')) {
		add({ name: 'Reorder List', band: 'WHAT TO REORDER (RIGHT NOW)', header: ['Item', 'Category', 'Status', 'On shelf', 'Borrowed', 'Reorder level', 'Buy'], rows: inv.stockAlerts.map((a) => [(a.itemName ?? a.name) + (a.specification ? ` · ${a.specification}` : ''), a.category, a.status === 'out' ? 'None available' : 'Low', a.onShelf ?? a.quantity, a.onLoan ?? 0, a.reorderLevel ?? '', a.suggestedOrder ?? '']), widths: [28, 16, 14, 10, 10, 14, 8] });
		const v = inv.valuation;
		if (v) {
			add({ name: 'Equipment Value', band: `STOCK VALUE — ${v.totals.priced} OF ${v.totals.items} ITEMS PRICED`, header: ['Category', 'Items', 'Priced', 'Units', 'Value (PHP)'], rows: [...v.categories.map((c) => [c.category, c.items, c.priced, c.units, c.value]), ['Total', v.totals.items, v.totals.priced, v.totals.units, v.totals.value]], widths: [22, 10, 10, 12, 16] });
		}
		add({ name: 'Damage Rate', band: 'DAMAGE RATE PER ITEM', header: ['Item', 'Category', 'Checked', 'Damaged', 'Missing', 'Problem rate (%)'], rows: inv.damageRateItems.map((d) => [d.name, d.category, d.totalInspected, d.damaged, d.missing, d.incidentRate]), widths: [28, 16, 10, 10, 10, 16] });
		add({ name: 'Not Borrowed', band: 'ITEMS NOT BORROWED IN THE PERIOD', header: ['Item', 'Size', 'Category', 'Owned', 'Last borrowed'], rows: (inv.unusedItems ?? []).map((u) => [u.name, u.specification ?? '', u.category, u.owned, u.lastBorrowedAt ? fmtDate(u.lastBorrowedAt) : 'Never']), widths: [28, 14, 16, 10, 18] });
		add({ name: 'Movements', band: 'STOCK MOVEMENTS BY KIND', header: ['What happened', 'Times', 'Units in', 'Units out'], rows: (inv.movementSummary ?? []).map((m) => [m.label, m.entries, m.unitsIn, m.unitsOut]), widths: [28, 10, 12, 12] });
		const l = report.lossAndDamage.summary;
		add({
			name: 'Loss and Damage',
			band: 'LOSS AND DAMAGE',
			header: ['Measure', 'Value'],
			rows: [
				['Cases opened', l.periodTotal ?? 0],
				['Missing', l.periodMissing ?? 0],
				['Damaged', l.periodDamaged ?? 0],
				['Units to replace', l.periodUnits ?? 0],
				['Units replaced', l.periodUnitsReplaced ?? 0],
				['Cases still open', l.periodPending ?? 0],
				['Value of the cases (PHP)', l.periodValue ?? 0],
				['Units written off', l.writtenOffUnits ?? 0],
				['Value written off (PHP)', l.writtenOffValue ?? 0]
			],
			widths: [28, 16]
		});
		add({ name: 'Required Items', band: 'REQUIRED ITEMS', header: ['Item', 'Category', 'Current', 'Last month', 'Difference', 'Donations'], rows: inv.requiredItems.map((i) => [i.name, i.category, i.quantity, i.eomCount, i.variance, i.donations]), widths: [28, 16, 10, 12, 12, 12] });
		add({ name: 'Inventory Variance', band: 'INVENTORY VARIANCE', header: ['Item', 'Category', 'Current', 'Last month', 'Difference'], rows: inv.eomVariance.map((i) => [i.name, i.category, i.quantity, i.eomCount, i.variance]), widths: [28, 18, 12, 12, 12] });
		if (inv.stockAdjustments.length) {
			add({ name: 'Count Adjustments', band: 'COUNT ADJUSTMENTS', header: ['Item', 'Type', 'Qty', 'Reason', 'Notes', 'Date'], rows: inv.stockAdjustments.map((a) => [a.itemName, a.quantity > 0 ? 'Restock' : 'Loss/Damage', a.quantity, a.purpose ?? '', a.notes ?? '', fmtDate(a.createdAt ?? a.date)]), widths: [26, 16, 8, 22, 24, 18] });
		}
		if (inv.donationRecords?.length) {
			add({
				name: 'Donor Contributions',
				band: 'DONOR CONTRIBUTIONS',
				header: ['Donor', 'Item', 'Qty', 'Unit', 'Unit Cost', 'Total Value', 'Deed', 'Purpose', 'Receipt', 'Date'],
				rows: inv.donationRecords.map((d) => [d.donorName, d.itemName, d.quantity, d.unit ?? '', d.unitCost ?? '', d.totalValue ?? '', d.deedStatus === 'signed' ? 'Signed' : 'Pending', d.purpose ?? '', d.receiptNumber ?? '', fmtDate(d.date ?? d.createdAt)]),
				widths: [24, 26, 8, 12, 12, 14, 10, 24, 18, 18]
			});
		}
	}

	if (want('students')) {
		add({ name: 'Student Risk', band: 'STUDENT RISK — TRUST SCORES', header: ['Student', 'Email', 'Trust Score', 'Tier', 'Requests', 'Returned', 'Obligations'], rows: report.studentRisk.trustScores.map((s) => [s.studentName, s.studentEmail, s.trustScore ?? 0, s.trustTierLabel ?? '', s.requestsTotal ?? 0, s.requestsReturned ?? 0, s.activeObligations ?? 0]), widths: [24, 26, 12, 14, 12, 12, 14] });
		add({ name: 'Repeat Offenders', band: 'REPEAT OFFENDERS', header: ['Student', 'Email', 'Incidents', 'Missing', 'Damaged', 'Overdue'], rows: report.studentRisk.repeatOffenders.map((s) => [s.studentName, s.studentEmail, s.incidents ?? s.duplicateCount ?? 0, s.missingCount ?? 0, s.damagedCount ?? 0, s.overdueCount ?? 0]), widths: [24, 26, 12, 10, 10, 10] });
	}

	if (want('walk-in')) {
		add({ name: 'Walk-in Transactions', band: 'WALK-IN TRANSACTIONS', header: ['Reference', 'Borrower', 'Class', 'Items', 'Borrowed', 'Due', 'Status'], rows: report.walkIns.transactions.map((t) => [t.id, t.studentName, t.classCode, t.items.map((it) => `${it.name} x${it.quantity}`).join('; '), fmtDate(t.borrowDate, true), fmtDate(t.returnDate), t.status === 'borrowed' ? 'Out' : t.status === 'returned' ? 'Returned' : 'Issue']), widths: [16, 22, 14, 30, 20, 16, 12] });
	}
	return out;
}

export interface AnalyticsExcelOptions {
	report: AnalyticsReport;
	rangeLabel: string;
	filtersLabel: string;
	userName: string;
	sections: string[];
	fileName: string;
}

export async function downloadAnalyticsExcel(opts: AnalyticsExcelOptions): Promise<void> {
	// Interop: some bundlers expose the namespace, others the default export.
	const mod: any = await import('exceljs');
	const ExcelJS = mod.default ?? mod;
	const wb = new ExcelJS.Workbook();
	wb.creator = 'CHTM-Cooks System';
	wb.created = new Date();

	const logos = await loadBrandLogos(wb);
	const meta = {
		rangeLabel: opts.rangeLabel,
		reportType: opts.filtersLabel && opts.filtersLabel !== 'None' ? opts.filtersLabel : 'All',
		userName: opts.userName || ''
	};
	for (const spec of analyticsSections(opts.report, opts.rangeLabel, opts.sections)) {
		buildSheet(wb, spec.rows.length ? spec : { ...spec, rows: [['Nothing in this period.']] }, logos, meta);
	}
	// Guarantee at least one sheet so ExcelJS can write a valid workbook.
	if (wb.worksheets.length === 0) {
		buildSheet(wb, { name: 'Report', band: 'ANALYTICS REPORT', header: ['Info'], rows: [['No sections selected.']], widths: [40] }, logos, meta);
	}
	await saveWorkbook(wb, opts.fileName);
}

function esc(v: unknown): string {
	return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/**
 * Opens the browser's print dialog with a branded, paginated report of the
 * same sections as the Excel file. "Save as PDF" there gives the PDF.
 */
export function printAnalyticsPdf(opts: Omit<AnalyticsExcelOptions, 'fileName'>): void {
	const specs = analyticsSections(opts.report, opts.rangeLabel, opts.sections);
	const scope = opts.filtersLabel && opts.filtersLabel !== 'None' ? opts.filtersLabel : 'All';
	const printed = new Date().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
	const tables = specs
		.map((s) => {
			const numeric = s.header.map((_, i) => s.rows.length > 0 && s.rows.every((r) => typeof r[i] === 'number'));
			const head = s.header.map((h, i) => `<th${numeric[i] ? ' class="n"' : ''}>${esc(h)}</th>`).join('');
			const body = s.rows.length
				? s.rows.map((r) => `<tr>${r.map((c, i) => `<td${numeric[i] ? ' class="n"' : ''}>${esc(typeof c === 'number' ? c.toLocaleString('en-US') : c)}</td>`).join('')}</tr>`).join('')
				: `<tr><td colspan="${s.header.length}" class="empty">Nothing in this period.</td></tr>`;
			return `<section><h2>${esc(s.band)}</h2><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></section>`;
		})
		.join('');
	const logos = BRAND_LOGO_URLS.map((u) => `<img src="${u}" alt="" />`).join('');
	const html = `<!doctype html><html><head><title>CHTM Cooks Analytics Report - ${esc(opts.rangeLabel)}</title><style>
		@page { size: A4 portrait; margin: 14mm 12mm; }
		* { box-sizing: border-box; }
		body { font-family: Calibri, 'Segoe UI', Roboto, Arial, sans-serif; color: #111827; margin: 0; font-size: 10.5px; }
		header { display: flex; align-items: center; gap: 14px; border-bottom: 3px solid #db2777; padding-bottom: 10px; }
		header .logos img { height: 52px; margin-right: 6px; }
		header .title { flex: 1; }
		header .title b { display: block; font-size: 13px; } header .title span { color: #6b7280; }
		header .meta { border: 1px solid #e5e7eb; padding: 6px 10px; font-size: 10px; line-height: 1.5; }
		h1 { font-size: 16px; margin: 14px 0 2px; }
		section { margin-top: 14px; break-inside: auto; }
		h2 { background: #db2777; color: #fff; font-size: 11px; letter-spacing: .04em; padding: 5px 8px; margin: 0; break-after: avoid; }
		table { width: 100%; border-collapse: collapse; }
		thead { display: table-header-group; }
		th { background: #fce7f3; text-align: left; padding: 4px 6px; border: 1px solid #e5e7eb; font-size: 10px; }
		td { padding: 4px 6px; border: 1px solid #e5e7eb; vertical-align: top; }
		tr { break-inside: avoid; } tbody tr:nth-child(even) td { background: #f9fafb; }
		.n { text-align: right; white-space: nowrap; } .empty { color: #6b7280; font-style: italic; }
		footer { margin-top: 18px; color: #6b7280; font-size: 9px; }
	</style></head><body>
		<header>
			<div class="logos">${logos}</div>
			<div class="title"><b>COLLEGE OF HOSPITALITY AND TOURISM MANAGEMENT</b><b>GORDON COLLEGE</b><span>OLONGAPO CITY</span></div>
			<div class="meta">Period: <b>${esc(opts.rangeLabel)}</b><br />Scope: ${esc(scope)}<br />Prepared by: ${esc(opts.userName || '—')}<br />Printed: ${esc(printed)}</div>
		</header>
		<h1>Analytics Report</h1>
		${tables || '<p class="empty">No sections selected.</p>'}
		<footer>Generated by CHTM Cooks. Figures reflect the records at the time of printing.</footer>
	</body></html>`;

	const frame = document.createElement('iframe');
	frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
	document.body.appendChild(frame);
	const doc = frame.contentDocument!;
	doc.open();
	doc.write(html);
	doc.close();
	const run = () => {
		frame.contentWindow?.focus();
		frame.contentWindow?.print();
		setTimeout(() => frame.remove(), 2000);
	};
	const imgs = Array.from(doc.images);
	Promise.all(imgs.map((im) => (im.complete ? Promise.resolve() : new Promise((r) => { im.onload = im.onerror = r; setTimeout(r, 4000); })))).then(run);
}
