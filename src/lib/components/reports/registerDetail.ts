/**
 * Side-panel details for one borrowing (request or desk walk-in): the items,
 * every step with who did it and when, and how it came back.
 */
import type { PanelDetail, PanelRow } from './ReportPanel.svelte';
import type { RegisterRow } from '$lib/api/reportTables';
import { formatDateTime } from '$lib/utils/dates';
import { statusBadge, statusLabel } from '$lib/utils/statusDisplay';
import { itemLine, plural, titleCase } from './reportTable.svelte';

const who = (name: string | null | undefined, at: string | null | undefined) =>
	[name, at ? formatDateTime(at) : null].filter(Boolean).join(' · ') || '—';

export function borrowerLine(r: RegisterRow): string {
	return [r.borrower.number, r.borrower.class, r.kind === 'walk_in' ? 'Desk walk-in' : null].filter(Boolean).join(' · ');
}

export function registerDetail(r: RegisterRow, extra: PanelRow[] = []): PanelDetail {
	const steps: PanelRow[] = [{ label: r.kind === 'walk_in' ? 'Walked in' : 'Requested', value: formatDateTime(r.requestedAt) }];
	if (r.kind === 'request') {
		if (r.steps.declined && !r.steps.approved) {
			steps.push({ label: 'Declined', value: who(r.steps.declined.name ?? 'Instructor', r.steps.declined.at), tone: 'red' });
		} else {
			steps.push({
				label: 'Approved',
				value: r.steps.approved
					? who(r.steps.approved.name, r.steps.approved.at)
					: r.status === 'pending_instructor' || r.status === 'pending_appeal'
						? 'Waiting for the instructor'
						: '—'
			});
			steps.push({ label: 'Prepared', value: r.steps.prepared ? who(r.steps.prepared.name, r.steps.prepared.at) : '—' });
		}
	}
	steps.push({ label: 'Handed over', value: r.steps.handedOver ? who(r.steps.handedOver.name ?? 'Lab desk', r.steps.handedOver.at) : '—' });
	if (r.steps.cancelled) steps.push({ label: 'Cancelled', value: who(r.steps.cancelled.name, r.steps.cancelled.at), tone: 'red' });
	else
		steps.push({
			label: 'Returned and checked',
			value: r.returnedAt ? who(r.steps.checked?.name ?? 'Lab desk', r.returnedAt) : r.status === 'overdue' ? 'Not returned' : 'Not yet',
			tone: !r.returnedAt && r.status === 'overdue' ? 'red' : undefined
		});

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
		badge: { label: statusLabel(r.status), cls: statusBadge(r.status) },
		sections: [
			{ title: 'Items', lines: r.items.map(itemLine) },
			{ title: 'Steps', rows: steps },
			{ title: 'Return', rows: ret },
			...(r.purpose ? [{ title: 'Purpose', note: r.purpose }] : []),
			...(r.rejectReason ? [{ title: 'Reason declined', note: r.rejectReason }] : [])
		]
	};
}
