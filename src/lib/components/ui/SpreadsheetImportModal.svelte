<script lang="ts" module>
	/** One column of an import sheet. */
	export interface ImportColumn {
		/** Field name sent to the server. */
		key: string;
		/** Header shown in the template and the preview. */
		label: string;
		required?: boolean;
		type?: 'text' | 'integer' | 'number' | 'date' | 'email';
		/** Sample value for the template's example row. */
		example?: string;
		/** Other header spellings to accept from existing sheets. */
		aliases?: string[];
	}
</script>

<script lang="ts">
	/**
	 * Import rows from an Excel or CSV file.
	 *
	 * Choose a file, see every row and anything wrong with it, then import.
	 * Nothing is sent until the sheet is clean, and the server saves the rows
	 * together, so an import never lands half-done.
	 */
	import type { Snippet } from 'svelte';
	import { Upload, Download, FileSpreadsheet, CircleAlert, CircleCheck, LoaderCircle, Check } from 'lucide-svelte';
	import Dialog from '$lib/components/ui/Dialog.svelte';
	import { ImportRowsError, type ImportRowIssue } from '$lib/api/imports';

	type Row = Record<string, string | number | undefined>;

	interface Props {
		title: string;
		description: string;
		columns: ImportColumn[];
		/** File name of the downloadable template, without extension. */
		templateName: string;
		/** Sends the rows; resolves with the sentence shown on success. */
		onImport: (rows: Row[]) => Promise<string>;
		onClose: () => void;
		/** Called after a successful import, before the user closes the dialog. */
		onImported?: () => void;
		/** Settings that apply to the whole import, shown above the file picker. */
		extra?: Snippet;
		/** False while those settings are incomplete. */
		ready?: boolean;
	}

	let { title, description, columns, templateName, onImport, onClose, onImported, extra, ready = true }: Props = $props();

	const MAX_ROWS = 500;
	const PREVIEW_ROWS = 50;

	let fileName = $state('');
	let rows = $state.raw<Row[]>([]);
	let issues = $state.raw<ImportRowIssue[]>([]);
	let parseError = $state<string | null>(null);
	let parsing = $state(false);
	let importing = $state(false);
	let done = $state<string | null>(null);

	const normalize = (header: string) => header.toLowerCase().replace(/[^a-z0-9]/g, '');

	/** Map a sheet's headers onto column keys, tolerant of spacing and case. */
	function headerMap(headers: string[]): Map<string, string> {
		const map = new Map<string, string>();
		for (const header of headers) {
			const h = normalize(header);
			const column = columns.find((c) => [c.label, c.key, ...(c.aliases ?? [])].some((name) => normalize(name) === h));
			if (column) map.set(header, column.key);
		}
		return map;
	}

	function toIsoDate(value: unknown): string | null {
		if (value instanceof Date && !Number.isNaN(value.getTime())) {
			// Spreadsheet dates are calendar dates: read them in local time.
			const pad = (n: number) => String(n).padStart(2, '0');
			return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
		}
		const text = String(value ?? '').trim();
		if (!text) return null;
		const parsed = new Date(text);
		return Number.isNaN(parsed.getTime()) ? null : toIsoDate(parsed);
	}

	/** Convert one cell to its column's type, or report why it cannot be. */
	function convert(column: ImportColumn, raw: unknown): { value?: string | number; problem?: string } {
		const text = raw instanceof Date ? raw.toISOString() : String(raw ?? '').trim();

		if (!text) {
			return column.required ? { problem: `${column.label} is required` } : {};
		}

		switch (column.type) {
			case 'integer': {
				const n = Number(text.replace(/,/g, ''));
				return Number.isInteger(n) && n > 0 ? { value: n } : { problem: `${column.label} must be a whole number above 0` };
			}
			case 'number': {
				const n = Number(text.replace(/[,₱\s]/g, ''));
				return Number.isFinite(n) && n >= 0 ? { value: n } : { problem: `${column.label} must be a number` };
			}
			case 'date': {
				const iso = toIsoDate(raw);
				return iso ? { value: iso } : { problem: `${column.label} is not a date` };
			}
			case 'email':
				return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) ? { value: text.toLowerCase() } : { problem: `${column.label} is not an email address` };
			default:
				return { value: text };
		}
	}

	async function readFile(input: HTMLInputElement): Promise<void> {
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;

		fileName = file.name;
		rows = [];
		issues = [];
		parseError = null;
		done = null;
		parsing = true;

		try {
			const XLSX = await import('xlsx');
			const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
			const sheet = workbook.Sheets[workbook.SheetNames[0]];
			const records = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: true });

			if (records.length === 0) {
				parseError = 'The first sheet has no rows under its header.';
				return;
			}
			if (records.length > MAX_ROWS) {
				parseError = `This file has ${records.length} rows. Import up to ${MAX_ROWS} at a time.`;
				return;
			}

			const map = headerMap(Object.keys(records[0]));
			const missing = columns.filter((c) => c.required && ![...map.values()].includes(c.key));
			if (missing.length) {
				parseError = `Missing column${missing.length === 1 ? '' : 's'}: ${missing.map((c) => c.label).join(', ')}. Download the template to see the expected headers.`;
				return;
			}

			const parsed: Row[] = [];
			const found: ImportRowIssue[] = [];

			records.forEach((record, index) => {
				const byKey: Record<string, unknown> = {};
				for (const [header, key] of map) byKey[key] = record[header];

				// Fully blank lines are spacing, not data.
				if (Object.values(byKey).every((v) => String(v ?? '').trim() === '')) return;

				const row: Row = {};
				for (const column of columns) {
					const { value, problem } = convert(column, byKey[column.key]);
					if (problem) found.push({ row: index + 2, message: problem });
					if (value !== undefined) row[column.key] = value;
				}
				parsed.push(row);
			});

			if (parsed.length === 0) {
				parseError = 'The first sheet has no rows under its header.';
				return;
			}

			rows = parsed;
			issues = found;
		} catch (err) {
			console.error('[Import] Could not read file:', err);
			parseError = 'This file could not be read. Use an Excel (.xlsx) or CSV file.';
		} finally {
			parsing = false;
		}
	}

	async function downloadTemplate(): Promise<void> {
		const XLSX = await import('xlsx');
		const sheet = XLSX.utils.aoa_to_sheet([columns.map((c) => c.label), columns.map((c) => c.example ?? '')]);
		sheet['!cols'] = columns.map((c) => ({ wch: Math.max(14, c.label.length + 4) }));
		const workbook = XLSX.utils.book_new();
		XLSX.utils.book_append_sheet(workbook, sheet, 'Import');
		XLSX.writeFile(workbook, `${templateName}.xlsx`);
	}

	async function runImport(): Promise<void> {
		if (!ready || !rows.length || issues.length) return;
		importing = true;
		parseError = null;
		try {
			done = await onImport(rows);
			onImported?.();
		} catch (err) {
			if (err instanceof ImportRowsError) {
				issues = err.rowErrors;
			}
			parseError = err instanceof Error ? err.message : 'The import failed. Nothing was saved.';
		} finally {
			importing = false;
		}
	}

	const previewColumns = $derived(columns.filter((c) => rows.some((r) => r[c.key] !== undefined) || c.required));
</script>

<!-- Spreadsheet import in the redesign's dialog (preview MODALS.importdon):
     Upload → Review → Done, nothing saved until every row is valid. -->
<Dialog open size="wide" {title} subtitle={description} tone="pink" steps={['Upload', 'Review', 'Done']} step={done ? 2 : rows.length ? 1 : 0} busy={importing} onclose={onClose}>
	{#snippet icon()}<FileSpreadsheet size={22} />{/snippet}
	{#if done}
		<ul class="mnext" style="grid-column:1/-1" role="status"><li><CircleCheck size={15} /><span><b>Import complete.</b> {done}</span></li></ul>
	{:else}
		{#if extra}<div style="grid-column:1/-1">{@render extra()}</div>{/if}
		<label class="drop" style="grid-column:1/-1;padding:28px" class:busy={parsing}>
			{#if parsing}<LoaderCircle size={22} class="animate-spin" /><b>Reading the file…</b>{:else}<Upload size={22} /><b>{fileName || 'Drop a file here or choose one'}</b><small>{fileName ? 'Click to choose another file' : 'Excel or CSV · first sheet only · up to ' + MAX_ROWS + ' rows'}</small>{/if}
			<input type="file" accept=".xlsx,.xls,.csv" hidden disabled={parsing} onchange={(e) => readFile(e.currentTarget)} />
		</label>
		<p class="hint" style="grid-column:1/-1;margin:0"><span>Columns: {columns.map((c) => c.label + (c.required ? ' *' : '')).join(', ')}</span><button type="button" class="btn sm" style="margin-left:auto" onclick={downloadTemplate}><Download size={14} />Template</button></p>
		{#if parseError}
			<p class="callout" style="grid-column:1/-1;margin:0" role="alert"><CircleAlert size={16} /><span>{parseError}</span></p>
		{/if}
		{#if issues.length}
			<div class="callout" style="grid-column:1/-1;margin:0;display:block" role="alert">
				<b>{issues.length} {issues.length === 1 ? 'problem' : 'problems'} to fix in the file. Nothing has been imported.</b>
				<ul style="margin:6px 0 0;padding-left:18px;max-height:160px;overflow-y:auto;font-size:12px">
					{#each issues.slice(0, 100) as issue, i (i)}<li><b>Row {issue.row}:</b> {issue.message}</li>{/each}
				</ul>
			</div>
		{/if}
		{#if rows.length}
			<div style="grid-column:1/-1">
				<p class="ml" style="margin:0 0 8px">{rows.length} {rows.length === 1 ? 'row' : 'rows'} {issues.length ? 'read' : 'ready'}{rows.length > PREVIEW_ROWS ? ` · showing the first ${PREVIEW_ROWS}` : ''}</p>
				<div class="tw" style="overflow-x:auto;max-height:300px">
					<table>
						<thead><tr><th>Row</th>{#each previewColumns as column (column.key)}<th style="white-space:nowrap">{column.label}</th>{/each}</tr></thead>
						<tbody>
							{#each rows.slice(0, PREVIEW_ROWS) as row, i (i)}
								<tr><td class="s">{i + 2}</td>{#each previewColumns as column (column.key)}<td title={String(row[column.key] ?? '')} style="max-width:12rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">{row[column.key] ?? '—'}</td>{/each}</tr>
							{/each}
						</tbody>
					</table>
				</div>
			</div>
		{/if}
	{/if}
	{#snippet footer()}
		<button type="button" class="btn" onclick={onClose} disabled={importing}>{done ? 'Close' : 'Cancel'}</button>
		{#if !done}
			<button type="button" class="btn primary" onclick={runImport} disabled={importing || !ready || rows.length === 0 || issues.length > 0}>{#if importing}<LoaderCircle size={15} class="animate-spin" />{:else}<Check size={15} />{/if}{importing ? 'Importing…' : `Import ${rows.length || ''} ${rows.length === 1 ? 'row' : 'rows'}`}</button>
		{/if}
	{/snippet}
</Dialog>
