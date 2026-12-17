/**
 * Side-panel details for one borrowing (request or desk walk-in): the items,
 * every step with who did it and when, and how it came back.
 */
import type { PanelDetail, PanelRow } from './ReportPanel.svelte';
import type { RegisterRow, Step } from '$lib/api/reportTables';
import { formatDateTime } from '$lib/utils/dates';
import { statusBadge, statusLabel } from '$lib/utils/statusDisplay';
import { plural, titleCase } from './reportTable.svelte';

const who = (name: string | null | undefined, at: string | null | undefined) =>
	[name, at ? formatDateTime(at) : null].filter(Boolean).join(' · ') || '—';

/** A step done by someone: their photo and name, then when. */
function stepRow(label: string, s: Step, fallback: string | null, tone?: PanelRow['tone']): PanelRow {
	const name = s.name ?? fallback;
	if (!name) return { label, value: who(null, s.at), tone };
	return { label, value: s.at ? formatDateTime(s.at) : '', person: { id: s.id ?? null, name, photo: s.photo ?? null }, tone };
}

export function borrowerLine(r: RegisterRow): string {
	return [r.borrower.number, r.borrower.class, r.kind === 'walk_in' ? 'Desk walk-in' : null].filter(Boolean).join(' · ');
}

export function registerDetail(r: RegisterRow, extra: PanelRow[] = []): PanelDetail {
	const steps: PanelRow[] = [{ label: r.kind === 'walk_in' ? 'Walked in' : 'Requested', value: formatDateTime(r.requestedAt) }];
	if (r.kind === 'request') {
		if (r.steps.declined && !r.steps.approved) {
			steps.push(stepRow('Declined', r.steps.declined, 'Instructor', 'red'));
		} else {
			steps.push(
				r.steps.approved
					? stepRow('Approved', r.steps.approved, null)
					: { label: 'Approved', value: r.status === 'pending_instructor' || r.status === 'pending_appeal' ? 'Waiting for the instructor' : '—' }
			);
			steps.push(r.steps.prepared ? stepRow('Prepared', r.steps.prepared, null) : { label: 'Prepared', value: '—' });
		}
	}
	steps.push(r.steps.handedOver ? stepRow('Handed over', r.steps.handedOver, 'Lab desk') : { label: 'Handed over', value: '—' });
	if (r.steps.cancelled) steps.push(stepRow('Cancelled', r.steps.cancelled, null, 'red'));
	else if (r.returnedAt) steps.push(stepRow('Returned and checked', { ...(r.steps.checked ?? { name: null }), at: r.returnedAt }, 'Lab desk'));
	else steps.push({ label: 'Returned and checked', value: r.status === 'overdue' ? 'Not returned' : 'Not yet', tone: r.status === 'overdue' ? 'red' : undefined });

	const ret: PanelRow[] = [{ label: 'Due', value: formatDateTime(r.dueAt) }];
	if (r.returnedAt) ret.push({ label: 'Result', value: r.daysLate ? `${plural(r.daysLate, 'day')} late` : 'On time', tone: r.daysLate ? 'amber' : 'green' });
	else if (r.status === 'overdue') ret.push({ label: 'Result', value: `Not returned · ${plural(r.daysLate ?? 0, 'day')} overdue`, tone: 'red' });
	const bad = r.items.filter((i) => i.damaged || i.missing);
	if (r.returnedAt || bad.length)
		ret.push({
			label: 'Condition',
			value: bad.length
				? bad.map((i) => [i.damaged ? `${i.damaged} damaged` : '', i.missing ? `${i.missing} missing` : ''].filter(Boolean).join(', ') + ` (${titleCase(i.name)})`).join('; ')
				: 'All good',
			tone: bad.length ? 'amber' : 'green'
		});
	ret.push(...extra);

	return {
		title: r.borrower.name,
		subtitle: [borrowerLine(r), r.reference].filter(Boolean).join(' · '),
		media: { kind: 'person', id: r.borrower.id, name: r.borrower.name, photo: r.borrower.photo ?? null },
		requestId: r.kind === 'request' ? r.id : null,
		badge: { label: statusLabel(r.status), cls: statusBadge(r.status) },
		sections: [
			{
				title: 'Equipment',
				equipment: r.items.map((i) => {
					const bad = [i.damaged ? `${i.damaged} damaged` : '', i.missing ? `${i.missing} missing` : ''].filter(Boolean).join(' · ');
					return { id: i.itemId ?? null, name: titleCase(i.name), picture: i.picture ?? null, note: `× ${i.quantity}${bad ? ` · ${bad}` : ''}`, tone: bad ? ('red' as const) : undefined };
				})
			},
			{ title: 'Steps', rows: steps },
			{ title: 'Return', rows: ret },
			...(r.purpose ? [{ title: 'Purpose', note: r.purpose }] : []),
			...(r.rejectReason ? [{ title: 'Reason declined', note: r.rejectReason }] : [])
		]
	};
}
