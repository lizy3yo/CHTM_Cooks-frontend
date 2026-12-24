/**
 * The student's one open request, shaped for the order-status page
 * (preview `f_onereq.js`: RQ, rqHero, rqTrack). Students have one request at a
 * time, so "Request equipment" shows where it stands: the stage, when it will
 * move, the one thing to do now, the progress steps, the equipment, the pickup
 * and return facts and the request's real history.
 */
import type { BorrowRequestRecord, BorrowRequestStatus } from '$lib/api/borrowRequests';
import type { ReplacementObligation } from '$lib/api/replacementObligations';
import { buildRequestTimeline, approverName, inspectionUnits } from '$lib/utils/requestTimeline';
import { statusLabel } from '$lib/utils/statusDisplay';
import { sizeLabel } from '$lib/utils/equipmentDisplay';

/** Statuses that count as "a request in progress" (BorrowRequestController). */
export const OPEN_STATUSES: BorrowRequestStatus[] = [
	'pending_instructor',
	'approved_instructor',
	'ready_for_pickup',
	'borrowed',
	'pending_return',
	'pending_appeal'
];

export type TrackerKind =
	| 'review'
	| 'appeal'
	| 'approved'
	| 'ready'
	| 'borrowed'
	| 'overdue'
	| 'returning'
	| 'declined'
	| 'hold';

export type TrackerIcon = 'clock' | 'check' | 'box' | 'x' | 'alert' | 'refresh';
export type StepState = 'done' | 'now' | 'todo' | 'bad';

export interface TrackStep {
	label: string;
	when: string;
	state: StepState;
}

export interface TrackerItem {
	itemId: string;
	name: string;
	picture: string | null;
	quantity: number;
	note: string;
	bad: boolean;
}

export interface TrackerLogEntry {
	title: string;
	by: string;
	when: string;
	icon: TrackerIcon;
}

export interface TrackerView {
	kind: TrackerKind;
	record: BorrowRequestRecord | null;
	/** "REQ-1A2B3C" */
	code: string;
	/** Status key for the badge (statusDisplay). */
	status: string;
	tone: 'amber' | 'blue' | 'indigo' | 'violet' | 'gray' | 'red' | 'orange';
	icon: TrackerIcon;
	title: string;
	sub: string;
	head: string;
	eta: string;
	text: string;
	showQr: boolean;
	canCancel: boolean;
	canAppeal: boolean;
	/** Why Appeal is not offered on a declined request (shown instead). */
	appealNote: string;
	track: TrackStep[];
	items: TrackerItem[];
	factsTitle: string;
	facts: Array<[string, string]>;
	next: string[];
	log: TrackerLogEntry[];
	helpTitle: string;
	helpText: string;
	/** On hold: what is owed (for the "How to replace it" dialog). */
	owed: { title: string; sub: string; due: string } | null;
}

/** The school's time zone (utils/dates.ts uses the same one). */
const TZ = 'Asia/Manila';

export function requestCode(id: string): string {
	return `REQ-${id.slice(-6).toUpperCase()}`;
}

function toDate(value: string | null | undefined): Date | null {
	if (!value) return null;
	const d = new Date(value);
	return Number.isNaN(d.getTime()) ? null : d;
}

/** YYYY-MM-DD of a moment in the school's time zone. */
export function dayKey(value: Date | string): string {
	const d = typeof value === 'string' ? new Date(value) : value;
	return d.toLocaleDateString('en-CA', { timeZone: TZ });
}

function isToday(d: Date): boolean {
	return dayKey(d) === dayKey(new Date());
}

/** "Sat, Dec 19" (or "Today, Thu, Dec 17"). */
export function dayLabel(value: string | null | undefined, sayToday = true): string {
	const d = toDate(value);
	if (!d) return '—';
	const label = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: TZ });
	return sayToday && isToday(d) ? `Today, ${label}` : label;
}

/** "2:10 PM" */
export function timeLabel(value: string | null | undefined): string {
	const d = toDate(value);
	if (!d) return '—';
	return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: TZ });
}

/** "Wed, Dec 16 · 2:10 PM" */
export function dayTimeLabel(value: string | null | undefined): string {
	const d = toDate(value);
	if (!d) return '—';
	return `${dayLabel(value, false)} · ${timeLabel(value)}`;
}

/** "Dec 16 · 2:10 PM", or "Today · 7:45 AM" for today. */
function shortWhen(value: string | null | undefined): string {
	const d = toDate(value);
	if (!d) return '';
	const day = isToday(d) ? 'Today' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: TZ });
	return `${day} · ${timeLabel(value)}`;
}

/** Step date under a tracker dot: "Today · 7:45 AM" or "Tue, Dec 15 · 2:10 PM". */
function stepWhen(value: string | null | undefined): string {
	const d = toDate(value);
	if (!d) return '';
	return isToday(d) ? `Today · ${timeLabel(value)}` : dayTimeLabel(value);
}

function plural(n: number, one: string, many = `${one}s`): string {
	return `${n} ${n === 1 ? one : many}`;
}

/** The purpose line as sent by the form: "Lab Exercise (In-School Use): details | Notes: notes". */
export function parsePurpose(text: string | null | undefined): { kind: string; details: string; notes: string } {
	const raw = (text ?? '').trim();
	const m = raw.match(/^(.+?) \((?:In-School|Outdoor) Use\):\s*([\s\S]*?)(?:\s*\|\s*Notes:\s*([\s\S]*))?$/);
	if (!m) return { kind: '', details: raw, notes: '' };
	const kind = m[1].trim();
	return { kind: kind.charAt(0) + kind.slice(1).toLowerCase(), details: m[2].trim(), notes: (m[3] ?? '').trim() };
}

function purposeText(r: BorrowRequestRecord): string {
	const p = parsePurpose(r.purpose);
	return [p.kind, p.details].filter(Boolean).join(' · ') || '—';
}

function classText(r: BorrowRequestRecord, classNames?: Map<string, string>): string {
	const known = classNames?.get(String(r.classCodeId));
	if (known) return known;
	const c = (r as unknown as { classCode?: { courseCode?: string; section?: string; courseName?: string } }).classCode;
	if (!c) return '—';
	return [c.courseCode, c.section].filter(Boolean).join(' · ') || c.courseName || '—';
}

function instructorOf(r: BorrowRequestRecord): string {
	return r.instructor?.fullName?.trim() || 'your instructor';
}

function isCancelled(r: BorrowRequestRecord): boolean {
	return r.status === 'cancelled' || (r.status === 'rejected' && r.rejectReason === 'Request cancelled by student');
}

/** True once the borrow day is over (appeals close then; same rule as the server). */
export function borrowDayPassed(r: BorrowRequestRecord): boolean {
	const d = toDate(r.borrowDate || r.returnDate);
	if (!d) return false;
	return dayKey(new Date()) > dayKey(d);
}

/** A declined request the student can still act on (appeal or start over). */
export function isActionableDecline(r: BorrowRequestRecord): boolean {
	if (r.status !== 'rejected' || isCancelled(r)) return false;
	const decided = toDate(r.rejectedAt ?? r.updatedAt);
	const recent = !!decided && Date.now() - decided.getTime() < 7 * 86_400_000;
	return recent || ((r.appealCount ?? 0) === 0 && !borrowDayPassed(r));
}

/** Units of a returned line that are missing or damaged. */
function lineProblem(item: BorrowRequestRecord['items'][number]): { missing: number; damaged: number } {
	const u = inspectionUnits(item);
	return { missing: u.missing, damaged: u.damaged };
}

/** "8 hours 5 min left" style countdown to the return time (today only). */
function timeLeft(returnIso: string): string {
	const due = toDate(returnIso);
	if (!due) return '';
	const mins = Math.round((due.getTime() - Date.now()) / 60_000);
	if (mins <= 0 || mins > 24 * 60) return '';
	const h = Math.floor(mins / 60);
	const m = mins % 60;
	return h ? `${h} h ${m} min left` : `${m} min left`;
}

function logFor(r: BorrowRequestRecord): TrackerLogEntry[] {
	const instructor = instructorOf(r);
	const out: TrackerLogEntry[] = [];
	for (const s of buildRequestTimeline(r, { viewer: 'student' })) {
		if (!s.at || s.state === 'upcoming' || s.state === 'current') continue;
		const by = s.actor ?? 'Lab system';
		const when = shortWhen(s.at);
		switch (s.kind) {
			case 'submitted':
				out.push({ title: `Sent to ${instructor === 'your instructor' ? 'your instructor' : instructor}`, by, when, icon: 'check' });
				break;
			case 'approved':
				out.push({ title: 'Approved', by, when, icon: 'check' });
				break;
			case 'ready':
				out.push({ title: 'Ready for pickup', by, when, icon: 'box' });
				break;
			case 'pickup': {
				const pcs = r.items.reduce((a, i) => a + i.quantity, 0);
				out.push({ title: `Picked up · ${plural(pcs, 'piece')}`, by, when, icon: 'check' });
				break;
			}
			case 'return':
				out.push({ title: 'Brought back to the lab desk', by, when, icon: 'refresh' });
				break;
			case 'checkin':
				out.push({ title: 'Checked by the custodian', by, when, icon: 'check' });
				break;
			case 'returned':
				out.push({ title: 'Returned in good condition', by, when, icon: 'check' });
				break;
			case 'issues':
				out.push({ title: s.note ? `Returned with a problem: ${s.note}` : 'Returned with a problem', by, when, icon: 'alert' });
				break;
			case 'resolved':
				out.push({ title: 'Replacement received', by, when, icon: 'refresh' });
				break;
			case 'declined':
				out.push({ title: 'Declined', by, when, icon: 'x' });
				break;
			case 'appealed':
				out.push({ title: 'Appeal sent', by, when, icon: 'refresh' });
				break;
			case 'cancelled':
				out.push({ title: 'Cancelled', by, when, icon: 'x' });
				break;
			case 'expired':
				out.push({ title: 'Not picked up on the booked day', by, when, icon: 'x' });
				break;
			default:
				break;
		}
	}
	return out.reverse();
}

function itemsOf(
	r: BorrowRequestRecord,
	note: (item: BorrowRequestRecord['items'][number]) => { note: string; bad?: boolean }
): TrackerItem[] {
	return r.items.map((i) => {
		const n = note(i);
		return { itemId: i.itemId, name: i.name, picture: i.picture ?? null, quantity: i.quantity, note: [sizeLabel(i.specification), n.note].filter(Boolean).join(' · '), bad: !!n.bad };
	});
}

function openFacts(r: BorrowRequestRecord, classNames?: Map<string, string>): Array<[string, string]> {
	const sameDay = dayKey(r.borrowDate) === dayKey(r.returnDate);
	const p = parsePurpose(r.purpose);
	const facts: Array<[string, string]> = [
		['Day', dayLabel(r.borrowDate)],
		['Pick up', `${timeLabel(r.borrowDate)} · Lab desk`],
		['Return by', sameDay ? `${timeLabel(r.returnDate)} the same day` : dayTimeLabel(r.returnDate)],
		['Class', classText(r, classNames)],
		['Instructor', r.instructor?.fullName?.trim() || '—'],
		['Purpose', purposeText(r)],
		['Used', r.usageLocation === 'outdoor' ? 'Outside school' : 'In school']
	];
	if (p.notes) facts.push(['Notes for the custodian', p.notes]);
	return facts;
}

interface Options {
	/** Equipment the class requires (from the catalog, when it is known). */
	requiredIds?: Set<string>;
	/** "COURSE · Section" for each of the student's classes, by class id. */
	classNames?: Map<string, string>;
}

/** Build the page for an open request (or a declined one the student can still act on). */
export function buildOpenView(r: BorrowRequestRecord, opts: Options = {}): TrackerView {
	const code = requestCode(r.id);
	const instructor = instructorOf(r);
	// Whoever decided: an admin can answer in place of the instructor.
	const decliner = r.events?.filter((e) => e.event === 'rejected').at(-1)?.actorName;
	const decider = decliner || approverName(r) || instructor;
	const day = dayLabel(r.borrowDate);
	const borrowDayToday = isToday(new Date(r.borrowDate));
	const pickTime = timeLabel(r.borrowDate);
	const backTime = timeLabel(r.returnDate);
	const required = opts.requiredIds;
	const choiceNote = (i: BorrowRequestRecord['items'][number]) => ({
		// Until the class's required equipment is known, the category is the safe note.
		note: !required ? i.category || 'Your choice' : required.has(i.itemId) ? 'Required for your class' : 'Your choice'
	});

	const sent: TrackStep = { label: 'Sent', when: stepWhen(r.createdAt), state: 'done' };
	const base = {
		record: r,
		code,
		title: 'Your request',
		sub: `sent ${dayTimeLabel(r.createdAt)}`,
		showQr: false,
		canCancel: false,
		canAppeal: false,
		appealNote: '',
		factsTitle: 'Pickup and return',
		facts: openFacts(r, opts.classNames),
		log: logFor(r),
		helpTitle: 'One request at a time',
		helpText: 'You can send your next request after this one is returned.',
		owed: null
	};
	const laterSteps = (from: 'ready' | 'borrowed'): TrackStep[] =>
		from === 'ready'
			? [
					{ label: 'Ready for pickup', when: `On ${dayLabel(r.borrowDate)}`, state: 'todo' },
					{ label: 'Borrowed', when: `${day} · ${pickTime}`, state: 'todo' },
					{ label: 'Returned', when: `${day} · by ${backTime}`, state: 'todo' }
				]
			: [
					{ label: 'Borrowed', when: `${day} · ${pickTime}`, state: 'todo' },
					{ label: 'Returned', when: `${day} · by ${backTime}`, state: 'todo' }
				];

	switch (r.status) {
		case 'pending_instructor':
			return {
				...base,
				kind: 'review',
				status: r.status,
				tone: 'amber',
				icon: 'clock',
				head: 'Waiting for your instructor',
				eta: 'Usually answered within a day',
				text: `${instructor === 'your instructor' ? 'Your instructor' : instructor} is reviewing your request. You will get a notification as soon as it is approved. You can still cancel it.`,
				canCancel: true,
				track: [sent, { label: 'Approved', when: `Waiting for ${instructor}`, state: 'now' }, ...laterSteps('ready')],
				items: itemsOf(r, choiceNote),
				next: [
					'Your instructor approves or declines it.',
					'The custodian prepares your equipment.',
					`On ${dayLabel(r.borrowDate, false)} you pick it up at the lab desk with your QR code.`
				]
			};
		case 'pending_appeal':
			return {
				...base,
				kind: 'appeal',
				status: r.status,
				tone: 'amber',
				icon: 'refresh',
				head: 'Your appeal is being reviewed',
				eta: 'Usually answered within a day',
				text: `${instructor === 'your instructor' ? 'Your instructor' : instructor} is looking at your appeal again. You will get a notification when they decide. You can still cancel the request.`,
				canCancel: true,
				track: [
					sent,
					{ label: 'Appeal sent', when: stepWhen(r.appealedAt), state: 'done' },
					{ label: 'Approved', when: `Waiting for ${instructor}`, state: 'now' },
					...laterSteps('ready')
				],
				items: itemsOf(r, choiceNote),
				next: [
					'Your instructor reads your appeal and decides.',
					'If it is approved, the custodian prepares your equipment.',
					`On ${dayLabel(r.borrowDate, false)} you pick it up at the lab desk with your QR code.`
				]
			};
		case 'approved_instructor':
			return {
				...base,
				kind: 'approved',
				status: r.status,
				tone: 'blue',
				icon: 'check',
				head: 'Approved · being prepared',
				eta: `Ready on ${dayLabel(r.borrowDate, false)} from ${pickTime}`,
				text: 'Your instructor approved it. The custodian is getting your equipment ready, and you will be told when you can pick it up.',
				track: [
					sent,
					{ label: 'Approved', when: stepWhen(r.approvedAt), state: 'done' },
					{ label: 'Ready for pickup', when: 'Being prepared', state: 'now' },
					...laterSteps('borrowed')
				],
				items: itemsOf(r, choiceNote),
				next: [
					'The custodian marks it ready.',
					`On ${dayLabel(r.borrowDate, false)} you show your QR code at the lab desk.`,
					'Check each piece before you leave the desk.'
				]
			};
		case 'ready_for_pickup':
			return {
				...base,
				kind: 'ready',
				status: r.status,
				tone: 'indigo',
				icon: 'box',
				head: 'Ready for pickup',
				eta: borrowDayToday ? `Pick up today by ${backTime}` : `Pick up on ${dayLabel(r.borrowDate, false)} from ${pickTime}`,
				text: 'Go to the lab desk and show your QR code. Check each piece before you leave: anything already wrong must be reported then, so it is not counted against you.',
				showQr: true,
				track: [
					sent,
					{ label: 'Approved', when: stepWhen(r.approvedAt), state: 'done' },
					{ label: 'Ready for pickup', when: r.releasedAt ? `Since ${stepWhen(r.releasedAt)}` : 'Now', state: 'now' },
					{ label: 'Borrowed', when: borrowDayToday ? 'Today' : day, state: 'todo' },
					{ label: 'Returned', when: `${day}, by ${backTime}`, state: 'todo' }
				],
				items: itemsOf(r, choiceNote),
				next: [
					'Show your QR code at the lab desk.',
					'Check every piece with the custodian.',
					`Bring it all back by ${backTime}${borrowDayToday ? ' today' : ` on ${dayLabel(r.borrowDate, false)}`}.`
				]
			};
		case 'borrowed': {
			const overdue = new Date(r.returnDate).getTime() < Date.now();
			const dueToday = isToday(new Date(r.returnDate));
			const left = dueToday ? timeLeft(r.returnDate) : '';
			const lateDays = Math.max(1, Math.ceil((Date.now() - new Date(r.returnDate).getTime()) / 86_400_000));
			return {
				...base,
				kind: overdue ? 'overdue' : 'borrowed',
				status: overdue ? 'overdue' : r.status,
				tone: overdue ? 'red' : 'violet',
				icon: overdue ? 'alert' : 'clock',
				head: overdue ? 'Your return is late' : 'You have the equipment',
				eta: overdue
					? `It was due ${dayTimeLabel(r.returnDate)}`
					: `Return by ${backTime}${dueToday ? '' : ` on ${dayLabel(r.returnDate, false)}`}${left ? ` · ${left}` : ''}`,
				text: overdue
					? `Bring every piece back to the lab desk now and show the same QR code. ${lateDays >= 3 ? 'Borrowing is on hold until it is back. ' : ''}Late returns lower your trust score; missing or damaged pieces must be replaced.`
					: `Bring every piece back to the lab desk by ${backTime}${dueToday ? ' today' : ` on ${dayLabel(r.returnDate, false)}`} and show the same QR code. Late returns lower your trust score; missing or damaged pieces must be replaced.`,
				showQr: true,
				track: [
					sent,
					{ label: 'Approved', when: stepWhen(r.approvedAt), state: 'done' },
					{ label: 'Ready for pickup', when: stepWhen(r.releasedAt), state: 'done' },
					{ label: 'Borrowed', when: r.pickedUpAt ? `Picked up ${isToday(new Date(r.pickedUpAt)) ? timeLabel(r.pickedUpAt) : dayTimeLabel(r.pickedUpAt)}` : 'Picked up', state: 'now' },
					{
						label: 'Returned',
						when: overdue ? `Late · was due ${dayLabel(r.returnDate, false)}` : `Due ${dueToday ? 'today' : dayLabel(r.returnDate, false)}, ${backTime}`,
						state: overdue ? 'bad' : 'todo'
					}
				],
				items: itemsOf(r, () => ({ note: 'With you now' })),
				next: [
					'Use and clean the equipment.',
					`Bring every piece to the lab desk by ${backTime}${overdue ? ', as soon as you can' : ''}.`,
					'The custodian checks it, then this moves to History.'
				]
			};
		}
		case 'pending_return':
			return {
				...base,
				kind: 'returning',
				status: r.status,
				tone: 'orange',
				icon: 'refresh',
				head: 'Being checked by the custodian',
				eta: 'Usually done the same day',
				text: 'You brought the equipment back. The custodian is checking each piece. Once it is checked, this request moves to History and you can send the next one.',
				track: [
					sent,
					{ label: 'Approved', when: stepWhen(r.approvedAt), state: 'done' },
					{ label: 'Borrowed', when: stepWhen(r.pickedUpAt), state: 'done' },
					{ label: 'Returned', when: 'Being checked', state: 'now' }
				],
				items: itemsOf(r, () => ({ note: 'Being checked' })),
				next: ['The custodian checks every piece.', 'Good pieces go back on the shelf.', 'This request moves to History.']
			};
		default: {
			// Declined, and the student can still appeal or start over.
			const appealed = (r.appealCount ?? 0) > 0;
			const passed = borrowDayPassed(r);
			const canAppeal = !appealed && !passed;
			const reason = r.rejectReason?.trim();
			return {
				...base,
				kind: 'declined',
				status: 'rejected',
				tone: 'gray',
				icon: 'x',
				head: 'Your request was declined',
				eta: canAppeal
					? `You can appeal once, before ${dayLabel(r.borrowDate, false)}`
					: appealed
						? 'You already used your one appeal'
						: 'The borrow day has passed, so it cannot be appealed',
				text: `${decider}${reason ? `: "${reason}"` : ' declined it.'} ${canAppeal ? 'Appeal if you think this is a mistake, or start a new request.' : 'You can start a new request now.'}`,
				canAppeal,
				appealNote: canAppeal ? '' : appealed ? 'You already appealed this request once.' : 'Appeals close after the borrow day.',
				track: [sent, { label: 'Declined', when: stepWhen(r.rejectedAt ?? r.updatedAt), state: 'bad' }],
				items: itemsOf(r, choiceNote),
				next: canAppeal
					? ['Appeal once with a short reason, or', 'start a new request with what you need.']
					: ['Start a new request with what you need.', 'Ask your instructor if you are not sure what to request.'],
				helpText: 'This request is closed. You can start a new one now.'
			};
		}
	}
}

/**
 * Borrowing on hold: a replacement is owed, or a request is still `missing`.
 * `record` is the request the hold comes from, when it could be found.
 */
export function buildHoldView(
	record: BorrowRequestRecord | null,
	owed: ReplacementObligation[],
	classNames?: Map<string, string>
): TrackerView {
	const mine = record ? owed.filter((o) => o.borrowRequestId === record.id) : owed;
	const list = mine.length ? mine : owed;
	const code = record ? requestCode(record.id) : list[0] ? list[0].requestCode || requestCode(list[0].borrowRequestId ?? '') : 'Your request';
	const dues = list.map((o) => o.dueDate).filter(Boolean).sort();
	const due = dues[0] ?? null;
	const dueDay = due ? dayLabel(due, false) : '';
	const remaining = (o: ReplacementObligation) => Math.max(1, o.balance || o.quantity || o.amount || 1);
	const owedPieces = list.reduce((a, o) => a + remaining(o), 0);
	const one = list.length === 1 ? list[0] : null;
	// What was lost or broken; `remaining` is what must come back (3 for each by default).
	const lostCount = one ? Math.max(1, one.quantity || 0) : 0;
	const what = one
		? `${lostCount} ${one.itemName.toLowerCase()}`
		: list.length
			? plural(owedPieces, 'piece') + ' of equipment'
			: 'Equipment';
	const how = one && one.type === 'damaged' ? 'damaged' : 'missing';

	const facts: Array<[string, string]> = record
		? [
				['Borrowed on', dayTimeLabel(record.pickedUpAt ?? record.borrowDate)],
				['Returned', record.returnedAt || record.missingAt ? dayTimeLabel(record.returnedAt ?? record.missingAt) : 'Not returned'],
				['Class', classText(record, classNames)],
				['Instructor', record.instructor?.fullName?.trim() || '—'],
				['Purpose', purposeText(record)]
			]
		: list.map((o) => [o.itemName, `${remaining(o)} to replace · by ${dayLabel(o.dueDate, false)}`] as [string, string]);

	const items: TrackerItem[] = record
		? itemsOf(record, (i) => {
				const p = lineProblem(i);
				const ob = list.find((o) => o.itemId === i.itemId);
				const parts = [p.missing ? `${p.missing} missing` : '', p.damaged ? `${p.damaged} damaged` : ''].filter(Boolean);
				if (ob && !parts.length) parts.push(`${remaining(ob)} ${ob.type}`);
				if (parts.length) return { note: `${parts.join(', ')}${ob?.dueDate ? ` · replace by ${dayLabel(ob.dueDate, false)}` : ''}`, bad: true };
				return { note: i.inspection ? 'Returned in good condition' : 'Not checked in yet' };
			})
		: list.map((o) => ({
				itemId: o.itemId,
				name: o.itemName,
				picture: null,
				quantity: remaining(o),
				note: `${remaining(o)} ${o.type} · replace by ${dayLabel(o.dueDate, false)}`,
				bad: true
			}));

	const pickedUp = record?.pickedUpAt ?? null;
	const backAt = record?.returnedAt ?? record?.missingAt ?? null;
	const problem = one ? `${lostCount} ${one.itemName.toLowerCase()} ${how}` : list.length ? `${plural(owedPieces, 'piece')} to replace` : 'Equipment missing';

	const next = one
		? [
				`Buy or bring ${remaining(one) === 1 ? 'one' : remaining(one)} matching ${one.itemName.toLowerCase()}${remaining(one) === 1 ? '' : 's'} of the same kind and size.`,
				'Hand it to the custodian at the lab desk.',
				'Borrowing opens again as soon as it is checked.'
			]
		: list.length
			? [
					`Buy or bring the matching pieces, same kind and size: ${list.map((o) => `${remaining(o)} ${o.itemName.toLowerCase()}`).join(', ')}.`,
					'Hand them to the custodian at the lab desk.',
					'Borrowing opens again as soon as they are checked.'
				]
			: ['Talk to the custodian at the lab desk about the missing equipment.', 'Bring back or replace what is missing.', 'Borrowing opens again as soon as it is settled.'];

	return {
		kind: 'hold',
		record,
		code,
		status: 'missing',
		tone: 'red',
		icon: 'alert',
		title: 'Request equipment',
		sub: record ? `sent ${dayTimeLabel(record.createdAt)}` : 'Borrowing is on hold',
		head: 'Borrowing is on hold',
		eta: due ? `Replace it by ${dueDay}` : 'See the custodian at the lab desk',
		text: `${what.charAt(0).toUpperCase() + what.slice(1)} from ${code} ${one ? `${lostCount === 1 ? 'is' : 'are'} ${how}` : list.length ? 'must be replaced' : 'is missing'}. Bring ${one ? `${remaining(one) === 1 ? 'one' : remaining(one)} matching ${one.itemName.toLowerCase()}${remaining(one) === 1 ? '' : 's'}` : 'matching equipment'} to the lab desk. Until it is replaced you cannot send a new request, and missing or damaged equipment can lead to disciplinary action.`,
		showQr: false,
		canCancel: false,
		canAppeal: false,
		appealNote: '',
		track: [
			{ label: 'Picked up', when: stepWhen(pickedUp), state: 'done' },
			{ label: 'Returned', when: `${problem}${backAt ? ` · ${timeLabel(backAt)}` : ''}`, state: 'bad' },
			{ label: 'Replace it', when: due ? `By ${dueDay}` : 'As soon as you can', state: 'now' },
			{ label: 'Cleared', when: 'You can borrow again', state: 'todo' }
		],
		items,
		factsTitle: `About ${code}`,
		facts,
		next,
		log: record ? logFor(record) : [],
		helpTitle: 'You cannot send a new request yet',
		helpText: 'Borrowing opens again once the equipment is replaced.',
		owed: {
			title: one ? `How to replace the ${one.itemName.toLowerCase()}` : 'How to replace the equipment',
			sub: `${code} · ${one ? `${plural(remaining(one), 'piece')} owed` : plural(owedPieces || 1, 'piece') + ' owed'}${due ? ` · replace by ${dueDay}` : ''}`,
			due: dueDay
		}
	};
}

/** The badge for a status, in the preview's colours. */
export function statusTone(status: string): string {
	switch (status) {
		case 'pending_instructor':
			return 'amber';
		case 'pending_appeal':
			return 'violet';
		case 'approved_instructor':
			return 'blue';
		case 'ready_for_pickup':
			return 'indigo';
		case 'borrowed':
			return 'violet';
		case 'overdue':
			return 'red';
		case 'pending_return':
			return 'orange';
		case 'missing':
			return 'rose';
		case 'returned':
		case 'resolved':
			return 'green';
		default:
			return 'gray';
	}
}

export { statusLabel };
