/**
 * Sample data for the landing page's product screen. It is fed through the
 * app's real tracker builder (buildOpenView), so the hero shows exactly what a
 * student sees on "Request equipment", with made-up people instead of real ones.
 */
import type { BorrowRequestRecord } from '$lib/api/borrowRequests';
import { buildOpenView, type TrackerView } from '$lib/components/student/request/requestTracker';
import knives from '$lib/assets/Equipment/v2/006-knives.png';
import bowl from '$lib/assets/Equipment/v2/007-bowl.png';
import rollingPin from '$lib/assets/Equipment/v2/008-rolling-pin.png';

export const SAMPLE_STUDENT = { first: 'Juan', last: 'Dela Cruz' };

/** An ISO time on a day relative to today, in the school's time zone (Asia/Manila). */
function manila(dayOffset: number, hour: number, minute: number): string {
	const day = new Intl.DateTimeFormat('en-CA', {
		timeZone: 'Asia/Manila',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).format(new Date(Date.now() + dayOffset * 86_400_000));
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${day}T${pad(hour)}:${pad(minute)}:00+08:00`;
}

/** The time on the screen's clock: this morning, before the 1 PM pickup. */
export const SAMPLE_NOW = () => new Date(manila(0, 9, 25));

/** A request booked two days ago for today, approved and ready for pickup. */
export function sampleTrackerView(): TrackerView {
	const createdAt = manila(-2, 14, 10);
	const approvedAt = manila(-2, 16, 5);
	const releasedAt = manila(0, 7, 45);
	const student = { id: 'sample-student', firstName: SAMPLE_STUDENT.first, lastName: SAMPLE_STUDENT.last, fullName: `${SAMPLE_STUDENT.first} ${SAMPLE_STUDENT.last}` };

	const record = {
		id: '224',
		studentId: student.id,
		classCodeId: 'sample-class',
		classCode: { courseCode: 'HM 101', section: 'BSHM 1-A' },
		student,
		instructor: { id: 'sample-instructor', firstName: 'Ana', lastName: 'Reyes', fullName: 'Ana Reyes' },
		items: [
			{ itemId: 'sample-knife', name: 'Chef knife', quantity: 1, category: 'Knives', picture: knives },
			{ itemId: 'sample-bowl', name: 'Mixing bowl', quantity: 2, category: 'Prep ware', picture: bowl },
			{ itemId: 'sample-pin', name: 'Rolling pin', quantity: 1, category: 'Baking tools', picture: rollingPin }
		],
		purpose: 'Lab Exercise (In-School Use): Knife skills practical',
		usageLocation: 'school',
		borrowDate: manila(0, 13, 0),
		returnDate: manila(0, 17, 0),
		status: 'ready_for_pickup',
		approvedAt,
		releasedAt,
		events: [
			{ event: 'submitted', at: createdAt, actorId: null, actorName: student.fullName, actorRole: 'student', notes: null, outcome: null },
			{ event: 'approved', at: approvedAt, actorId: null, actorName: 'Ana Reyes', actorRole: 'instructor', notes: null, outcome: null },
			{ event: 'ready_for_pickup', at: releasedAt, actorId: null, actorName: 'Mark Santos', actorRole: 'custodian', notes: null, outcome: null }
		],
		createdAt,
		updatedAt: releasedAt
	} as unknown as BorrowRequestRecord;

	return buildOpenView(record, { requiredIds: new Set(['sample-knife']) });
}

/** "Dec 19": the short date the staff lists use (formatDate without this year). */
export function shortDay(dayOffset: number): string {
	return new Date(manila(dayOffset, 12, 0)).toLocaleDateString('en-US', {
		month: 'short',
		day: 'numeric',
		timeZone: 'Asia/Manila'
	});
}

/** "Sat 19": a bookable day as the catalog cards label it (the day after tomorrow is the first). */
export function bookableDay(offset: number): string {
	const at = new Date(manila(offset, 12, 0));
	const part = (o: Intl.DateTimeFormatOptions) => at.toLocaleDateString('en-US', { ...o, timeZone: 'Asia/Manila' });
	return `${part({ weekday: 'short' })} ${part({ day: 'numeric' })}`;
}

/** "Dec 17, 2026 · 1:05 PM": the app's date and time (utils/dates formatDateTime), for a time today or earlier. */
export function dayTime(dayOffset: number, hour: number, minute: number): string {
	const at = new Date(manila(dayOffset, hour, minute));
	const date = at.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' });
	const time = at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });
	return `${date} · ${time}`;
}

/** The same sample request at each stage of the "How it works" steps, run through the real tracker builder. */
export function sampleStageView(status: 'pending_instructor' | 'approved_instructor' | 'ready_for_pickup' | 'borrowed' | 'pending_return'): TrackerView {
	const createdAt = manila(-2, 14, 10);
	const approvedAt = manila(-2, 16, 5);
	const releasedAt = manila(0, 7, 45);
	const pickedUpAt = manila(0, 13, 5);
	const student = { id: 'sample-student', firstName: SAMPLE_STUDENT.first, lastName: SAMPLE_STUDENT.last, fullName: `${SAMPLE_STUDENT.first} ${SAMPLE_STUDENT.last}` };
	const reached = ['pending_instructor', 'approved_instructor', 'ready_for_pickup', 'borrowed', 'pending_return'].indexOf(status);
	const record = {
		id: '224',
		studentId: student.id,
		classCodeId: 'sample-class',
		classCode: { courseCode: 'HM 101', section: 'BSHM 1-A' },
		student,
		instructor: { id: 'sample-instructor', firstName: 'Ana', lastName: 'Reyes', fullName: 'Ana Reyes' },
		items: [
			{ itemId: 'sample-knife', name: 'Chef knife', quantity: 1, category: 'Knives', picture: knives },
			{ itemId: 'sample-bowl', name: 'Mixing bowl', quantity: 2, category: 'Prep ware', picture: bowl }
		],
		purpose: 'Lab Exercise (In-School Use): Knife skills practical',
		usageLocation: 'school',
		borrowDate: manila(reached >= 2 ? 0 : 2, 13, 0),
		returnDate: manila(reached >= 2 ? 1 : 2, 17, 0),
		status,
		approvedAt: reached >= 1 ? approvedAt : null,
		releasedAt: reached >= 2 ? releasedAt : null,
		pickedUpAt: reached >= 3 ? pickedUpAt : null,
		events: [],
		createdAt,
		updatedAt: createdAt
	} as unknown as BorrowRequestRecord;
	return buildOpenView(record);
}
