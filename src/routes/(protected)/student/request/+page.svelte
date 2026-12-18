<script lang="ts">
	/**
	 * Request equipment: the student's one place for borrowing (approved preview,
	 * more-preview c_student.js PAGES.st_request and f_onereq.js).
	 *
	 * - A request in progress (or a hold, or a decline the student can still act
	 *   on): an order-status page that tracks it (RequestTracker).
	 * - Otherwise: the 4-step form (Equipment → Day and class → Purpose → Review).
	 *
	 * One request at a time: the server refuses a second one (403,
	 * code REQUEST_IN_PROGRESS) and books only from the day after tomorrow up to
	 * `maxAdvanceDays` ahead (BorrowRequestController::bookingWindow()).
	 */
	import { onMount, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import { get } from 'svelte/store';
	import { browser } from '$app/environment';
	import QRCode from 'qrcode';
	import {
		Search,
		Check,
		ChevronLeft,
		ChevronRight,
		Clock,
		Lock,
		Trash2,
		Plus,
		TriangleAlert,
		X,
		ScanLine,
		ClipboardList,
		FileText,
		RotateCcw,
		Info
	} from 'lucide-svelte';
	import '$lib/styles/redesign.css';
	import '$lib/components/student/request/request.css';
	import Dialog from '$lib/components/ui/Dialog.svelte';
	import ListFoot from '$lib/components/superadmin/ListFoot.svelte';
	import ItemImagePlaceholder from '$lib/components/ui/ItemImagePlaceholder.svelte';
	import RequestTracker from '$lib/components/student/request/RequestTracker.svelte';
	import {
		OPEN_STATUSES,
		buildOpenView,
		buildHoldView,
		isActionableDecline,
		requestCode,
		type TrackerView
	} from '$lib/components/student/request/requestTracker';
	import { sizedItemImage } from '$lib/utils/itemImage';
	import { catalogAPI, type CatalogItem, type CatalogResponse } from '$lib/api/catalog';
	import { openEquipment } from '$lib/stores/details.svelte';
	import { subscribeToInventoryChanges, type DayAvailability } from '$lib/api/inventory';
	import { borrowRequestsAPI, type BorrowRequestRecord } from '$lib/api/borrowRequests';
	import { replacementObligationsAPI, type ReplacementObligation } from '$lib/api/replacementObligations';
	import { donationsAPI } from '$lib/api/donations';
	import { type ClassCodeResponse } from '$lib/api/classCodes';
	import { statisticsAPI, type StudentStatisticsData } from '$lib/api/statistics';
	import { getBorrowSettings, peekBorrowSettings } from '$lib/api/borrowSettings';
	import { requestCartStore, requestCartItems, requestCartInitialized } from '$lib/stores/requestCart';
	import { practiceMode } from '$lib/stores/onboarding';
	import { seeded } from '$lib/ssr/pageSeed';
	import { toastStore } from '$lib/stores/toast';

	interface RequestItemOption {
		id: string;
		name: string;
		code: string;
		picture?: string;
		category: string;
		available: number;
		specification: string;
		status: string;
		location?: string;
		isrequired?: boolean;
		maxQuantityPerRequest?: number;
		/**
		 * Free/delayed counts for each bookable day, keyed YYYY-MM-DD. `available`
		 * above is the best of these days, so an item still shows up when it is
		 * free on one of them.
		 */
		availability?: Record<string, DayAvailability>;
	}

	interface SelectedRequestItem extends RequestItemOption {
		requestedQuantity: number;
	}

	/** Most pieces of one equipment a student can ask for in one request. */
	const MAX_PER_ITEM = 5;
	/** Purpose and notes together (the server stores them in one column). */
	const PURPOSE_LIMIT = 300;
	const APPEAL_MIN = 10;
	const APPEAL_MAX = 500;

	// ── Booking window ──────────────────────────────────────────────────────
	function formatDateForInput(date: Date): string {
		const year = date.getFullYear();
		const month = String(date.getMonth() + 1).padStart(2, '0');
		const day = String(date.getDate()).padStart(2, '0');
		return `${year}-${month}-${day}`;
	}

	function addDaysToDateInput(dateValue: string, days: number): string {
		const [year, month, day] = dateValue.split('-').map(Number);
		const next = new Date(year, month - 1, day);
		next.setDate(next.getDate() + days);
		return formatDateForInput(next);
	}

	function parseDay(dateValue: string): Date {
		const [year, month, day] = dateValue.split('-').map(Number);
		return new Date(year, month - 1, day);
	}

	/** "Sat, Dec 19" */
	function shortDayLabel(dateValue: string): string {
		if (!dateValue) return '—';
		return parseDay(dateValue).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
	}

	const today = formatDateForInput(new Date());
	// Same-day and next-day requests are never allowed: the earliest day is the
	// day after tomorrow; the latest comes from the borrowing settings.
	const minimumBorrowDate = addDaysToDateInput(today, 2);
	let maxAdvanceDays = $state(peekBorrowSettings()?.maxAdvanceDays ?? 7);
	const maximumBorrowDate = $derived(addDaysToDateInput(today, Math.max(2, maxAdvanceDays)));
	/** The strip: today and tomorrow (closed), then up to six bookable days. */
	const stripDays = $derived.by(() => {
		const out: string[] = [];
		for (let i = 0; i <= 7; i++) {
			const d = addDaysToDateInput(today, i);
			if (i >= 2 && d > maximumBorrowDate) break;
			out.push(d);
		}
		return out;
	});
	const stripBookable = $derived(stripDays.filter((d) => d >= minimumBorrowDate));

	// ── Form state ──────────────────────────────────────────────────────────
	let isLoading = $state(true);
	let isSubmitting = $state(false);
	let availableEquipment = $state<RequestItemOption[]>([]);
	let requiredItems = $state<RequestItemOption[]>([]);
	let selectedItems = $state<SelectedRequestItem[]>([]);
	let sseConnected = $state(false);
	let sseReconnecting = $state(false);
	let donationSSEUnsubscribe: (() => void) | null = null;
	let inventoryUnsubscribe: () => void = () => {};
	// Set on unmount so async setup that finishes late never subscribes to anything.
	let destroyed = false;
	// Cart entries currently being dropped as unavailable (see pruneUnavailableCartItems).
	const pruningItemIds = new Set<string>();
	let updateDebounceTimer: ReturnType<typeof setTimeout> | null = null;
	const UPDATE_DEBOUNCE_MS = 1000;

	// "Add equipment" picker
	let showItemSelector = $state(false);
	let searchQuery = $state('');
	let selectedCategoryFilter = $state<string>('all');
	let sortBy = $state<'name' | 'category' | 'availability'>('name');

	// Long equipment lists show 10 at a time, like every other list.
	const PER_PAGE = 10;
	let itemsPage = $state(1);
	let reviewPage = $state(1);
	let pickPage = $state(1);
	/** The rows of `list` on `page` (kept in range when the list shrinks). */
	function pageOf<T>(list: T[], page: number): T[] {
		const last = Math.max(1, Math.ceil(list.length / PER_PAGE));
		const cur = Math.min(Math.max(1, page), last);
		return list.slice((cur - 1) * PER_PAGE, cur * PER_PAGE);
	}
	// A new search, category or sort starts the picker on its first page.
	$effect(() => {
		void searchQuery;
		void selectedCategoryFilter;
		void sortBy;
		pickPage = 1;
	});

	let purpose = $state('lab-exercise');
	let purposeDetails = $state('');
	let usageLocation = $state<'school' | 'outdoor'>('school');
	// The earliest bookable day is picked to start with, like the preview.
	let borrowDate = $state(minimumBorrowDate);
	let borrowTime = $state('08:00');
	let returnTime = $state('17:00');
	let notes = $state('');
	let acknowledgeTerms = $state(false);
	let selectedClassCodeId = $state<string>('');
	const MY_CLASSES_URL = '/api/class-codes/my-classes';
	// Server-rendered with every student page (the layout reads it).
	let availableClassCodes = $state<ClassCodeResponse[]>(seeded<{ classCodes?: ClassCodeResponse[] }>(MY_CLASSES_URL)?.classCodes ?? []);
	let loadingClassCodes = $state(false);
	let classCodesLoaded = $state(false);
	let hasNoEnrollment = $state(false);
	/** The class check failed: says nothing about enrollment, so offer a retry. */
	let enrollmentError = $state(false);
	let classSearchQuery = $state('');

	let errors = $state<Record<string, string>>({});
	/** The server's answer to the last Send request, shown plainly on the review step. */
	let submitError = $state('');

	let currentStep = $state(1);
	const totalSteps = 4;
	const requestSteps = [
		{ number: 1, title: 'Equipment', description: 'What you need' },
		{ number: 2, title: 'Day and class', description: 'When and for which class' },
		{ number: 3, title: 'Purpose', description: 'What it is for' },
		{ number: 4, title: 'Review', description: 'Check and send' }
	];

	const purposeOptions = [
		{ value: 'lab-exercise', label: 'Lab Exercise', short: 'Lab exercise' },
		{ value: 'project', label: 'Project', short: 'Project' },
		{ value: 'demonstration', label: 'Demonstration', short: 'Demonstration' },
		{ value: 'other', label: 'Other', short: 'Other' }
	];

	// Photo lightbox (clicking an equipment photo)
	let previewPhoto = $state<{ src: string; alt: string } | null>(null);
	let showTermsModal = $state(false);
	let showResetDialog = $state(false);

	// Trust score gate: below 60 (Poor or Critical) cannot send new requests.
	let trustScoreValue = $state<number | null>(null);
	let hasLowTrust = $state(false);

	// ── The student's requests (tracker) ────────────────────────────────────
	const seedList = borrowRequestsAPI.peekCachedList({});
	let records = $state<BorrowRequestRecord[]>(seedList?.requests ?? []);
	let recordsKnown = $state(!!seedList);
	const seedOwed = replacementObligationsAPI.peekCachedObligations({ status: 'pending', limit: 20 });
	let owed = $state<ReplacementObligation[]>(seedOwed?.obligations ?? []);
	const seedMissing = borrowRequestsAPI.peekCachedList({ status: 'missing', limit: 1 });
	let missingRecord = $state<BorrowRequestRecord | null>(seedMissing?.requests[0] ?? null);
	/** The request a hold comes from, when it is not in the latest list. */
	let fetchedHoldRecord = $state<BorrowRequestRecord | null>(null);
	/** A declined request the student chose to move past ("Start a new request"). */
	let dismissedId = $state<string | null>(null);
	/** Ticks every minute so "time left" and "today" stay current. */
	let clock = $state(Date.now());
	let qrDataUrl = $state<string | null>(null);
	let showQrModal = $state(false);
	let showCancelDialog = $state(false);
	let showAppealDialog = $state(false);
	let showReplaceDialog = $state(false);
	let appealReason = $state('');
	let actionBusy = $state(false);

	const DISMISS_KEY = 'chtm.request.declinedSeen';

	const openRecord = $derived(records.find((r) => OPEN_STATUSES.includes(r.status)) ?? null);
	const holdActive = $derived(owed.length > 0 || !!missingRecord);
	const holdRecord = $derived.by(() => {
		if (missingRecord) return missingRecord;
		const id = owed[0]?.borrowRequestId;
		if (!id) return null;
		return records.find((r) => r.id === id) ?? (fetchedHoldRecord?.id === id ? fetchedHoldRecord : null);
	});
	const declinedRecord = $derived.by(() => {
		const latest = records[0];
		if (!latest || latest.id === dismissedId) return null;
		return isActionableDecline(latest) ? latest : null;
	});
	/** Set once the catalog (form) or the required-only read (tracker) is in. */
	let catalogLoaded = $state(false);
	let trackerRequiredIds = $state<Set<string> | null>(null);
	const requiredIds = $derived(
		catalogLoaded ? new Set(requiredItems.map((i) => i.id)) : (trackerRequiredIds ?? undefined)
	);
	const classNames = $derived(
		new Map(availableClassCodes.map((c) => [String(c.id), [c.courseCode, c.section].filter(Boolean).join(' · ')]))
	);
	const view = $derived.by((): TrackerView | null => {
		void clock;
		if (openRecord) return buildOpenView(openRecord, { requiredIds, classNames });
		if (holdActive) return buildHoldView(holdRecord, owed, classNames);
		if (declinedRecord) return buildOpenView(declinedRecord, { requiredIds, classNames });
		return null;
	});
	const mode = $derived(!recordsKnown ? 'loading' : view ? 'tracker' : 'form');
	/** The last finished request, for the "you can send your next one" note. */
	const lastReturned = $derived.by(() => {
		const latest = records[0];
		return latest && (latest.status === 'returned' || latest.status === 'resolved') ? latest : null;
	});
	/** Instructor of each class, from the student's own past requests. */
	const instructorByClass = $derived.by(() => {
		const map = new Map<string, string>();
		for (const r of records) {
			const n = r.instructor?.fullName?.trim();
			if (n && r.classCodeId && !map.has(String(r.classCodeId))) map.set(String(r.classCodeId), n);
		}
		return map;
	});

	// ── Availability ────────────────────────────────────────────────────────
	/** Days the catalog is asked about: the strip's bookable days, plus a later pick. */
	const catalogDates = $derived(
		borrowDate && !stripBookable.includes(borrowDate) && borrowDate >= minimumBorrowDate && borrowDate <= maximumBorrowDate
			? [...stripBookable.slice(0, 6), borrowDate]
			: stripBookable.slice(0, 7)
	);

	function catalogFilters(dates: string[]) {
		return { availability: 'all' as const, sortBy: 'name' as const, dates };
	}

	/**
	 * Best free count across the bookable days. Used as the selection ceiling so
	 * an item still appears when it is free on one day but taken on another;
	 * the exact day is checked again once the student picks a date.
	 */
	function bestAvailability(availability: Record<string, DayAvailability> | undefined, fallback: number): number {
		if (!availability) return fallback;
		const counts = Object.values(availability).map((a) => a?.free ?? 0);
		return counts.length > 0 ? Math.max(...counts) : fallback;
	}

	/** Free units of an item on one day, or null when that day is not known yet. */
	function freeOnDay(item: { availability?: Record<string, DayAvailability>; available: number }, date: string): number | null {
		if (!item.availability) return item.available;
		const day = item.availability[date];
		return day ? day.free : null;
	}

	function freeOn(item: { availability?: Record<string, DayAvailability>; available: number }, date: string): number {
		return freeOnDay(item, date) ?? item.available;
	}

	/** Units overdue from an earlier booking that may not return in time. */
	function delayedFor(item: { availability?: Record<string, DayAvailability> }, date: string): number {
		return item.availability?.[date]?.delayed ?? 0;
	}

	type DayKind = 'ok' | 'warn' | 'bad';
	/** How the chosen equipment fares on one day (the strip tiles and the line under them). */
	function dayStatus(date: string): { kind: DayKind; note: string; detail: string } {
		if (selectedItems.length === 0) return { kind: 'ok', note: 'Open', detail: 'add equipment to see what is free that day' };
		const lines = selectedItems.filter((i) => !i.isrequired);
		if (lines.some((i) => freeOnDay(i, date) === null)) return { kind: 'ok', note: 'Checking…', detail: 'checking what is free that day…' };
		const short = lines.find((i) => i.requestedQuantity > freeOn(i, date));
		if (short) {
			const f = freeOn(short, date);
			return f > 0
				? { kind: 'bad', note: `${short.name}: only ${f}`, detail: `only ${f} ${short.name} free that day. Ask for fewer or pick another day.` }
				: { kind: 'bad', note: `${short.name}: none`, detail: `no ${short.name} free that day. Pick another day.` };
		}
		let late = 0;
		let lateName = '';
		for (const i of lines) {
			const risk = Math.min(delayedFor(i, date), i.requestedQuantity - (freeOn(i, date) - delayedFor(i, date)));
			if (risk > 0) {
				late += risk;
				lateName ||= i.name;
			}
		}
		if (late > 0) return { kind: 'warn', note: `${late} may be late`, detail: `${lateName}: ${late} of yours may come back late` };
		return { kind: 'ok', note: 'All free', detail: 'all your equipment is free that day' };
	}

	const chosenDay = $derived(borrowDate ? dayStatus(borrowDate) : null);

	/** Most pieces of one line the student may ask for. */
	function maxFor(item: RequestItemOption): number {
		const perRequest = item.maxQuantityPerRequest ? Math.min(item.maxQuantityPerRequest, MAX_PER_ITEM) : MAX_PER_ITEM;
		// Required equipment is always issued, stock notwithstanding.
		return Math.max(1, item.isrequired ? perRequest : Math.min(perRequest, item.available));
	}

	// ── Derived helpers for the form ────────────────────────────────────────
	const totalPieces = $derived(selectedItems.reduce((a, i) => a + i.requestedQuantity, 0));
	const selectedClass = $derived(availableClassCodes.find((c) => c.id === selectedClassCodeId) ?? null);
	const filteredClassCodes = $derived(
		classSearchQuery.trim() === ''
			? availableClassCodes
			: availableClassCodes.filter((c) =>
					[c.courseCode, c.courseName, c.section, c.semester, c.academicYear]
						.join(' ')
						.toLowerCase()
						.includes(classSearchQuery.toLowerCase())
				)
	);
	const categories = $derived(Array.from(new Set([...availableEquipment, ...requiredItems].map((i) => i.category))).sort());
	const filteredEquipment = $derived.by(() => {
		let items = [...availableEquipment];
		if (searchQuery.trim()) {
			const q = searchQuery.toLowerCase();
			items = items.filter(
				(i) => i.name.toLowerCase().includes(q) || i.category.toLowerCase().includes(q) || i.specification.toLowerCase().includes(q)
			);
		}
		if (selectedCategoryFilter !== 'all') items = items.filter((i) => i.category === selectedCategoryFilter);
		items.sort((a, b) => {
			switch (sortBy) {
				case 'category':
					return a.category.localeCompare(b.category) || a.name.localeCompare(b.name);
				case 'availability':
					return b.available - a.available;
				default:
					return a.name.localeCompare(b.name);
			}
		});
		return items;
	});
	/** The day after the chosen one that can also be booked (picker hints). */
	const nextBookable = $derived(catalogDates.find((d) => d > borrowDate) ?? null);

	function buildPurposeText(): string {
		const purposeLabel = purposeOptions.find((o) => o.value === purpose)?.label || 'Request';
		const locationLabel = usageLocation === 'school' ? 'In-School Use' : 'Outdoor Use';
		const detail = purposeDetails.trim();
		const noteText = notes.trim();
		let composed = `${purposeLabel} (${locationLabel}): ${detail}`;
		if (noteText) composed = `${composed} | Notes: ${noteText}`;
		return composed;
	}
	/** Characters the student typed, against the 300 shared by purpose and notes. */
	const purposeOverhead = $derived(buildPurposeText().length - purposeDetails.trim().length - notes.trim().length);
	const typedChars = $derived(purposeDetails.trim().length + notes.trim().length);
	const charLimit = $derived(PURPOSE_LIMIT - purposeOverhead);

	// ── Times ───────────────────────────────────────────────────────────────
	const OPERATING_START = '08:00';
	const OPERATING_END = '17:00';
	const TIME_OPTIONS = Array.from({ length: 37 }, (_, i) => {
		const m = 8 * 60 + i * 15;
		return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
	});
	const PICKUP_OPTIONS = TIME_OPTIONS.filter((t) => t <= '16:00');
	const RETURN_OPTIONS = TIME_OPTIONS.filter((t) => t >= '09:00');

	function formatTimeTo12Hour(time24: string): string {
		if (!time24) return '—';
		const [hours, minutes] = time24.split(':').map(Number);
		const period = hours >= 12 ? 'PM' : 'AM';
		return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${period}`;
	}

	function minutesOf(t: string): number {
		const [h, m] = t.split(':').map(Number);
		return h * 60 + m;
	}

	/** Clamp a HH:MM string to the operating window [08:00, 17:00]. */
	function clampToOperatingHours(time: string): string {
		if (!time) return OPERATING_START;
		const minutes = minutesOf(time);
		if (minutes < 8 * 60) return OPERATING_START;
		if (minutes > 17 * 60) return OPERATING_END;
		return time;
	}

	const durationText = $derived.by(() => {
		const mins = minutesOf(returnTime) - minutesOf(borrowTime);
		if (mins <= 0) return '';
		const h = Math.floor(mins / 60);
		const m = mins % 60;
		return `${h ? `${h} ${h === 1 ? 'hour' : 'hours'}` : ''}${h && m ? ' ' : ''}${m ? `${m} min` : ''}`;
	});

	// Keep the return at least an hour after pickup, inside operating hours.
	$effect(() => {
		if (borrowDate && borrowTime && returnTime) {
			const b = minutesOf(borrowTime);
			if (minutesOf(returnTime) <= b + 60) {
				const next = Math.min(b + 60, 17 * 60);
				returnTime = `${String(Math.floor(next / 60)).padStart(2, '0')}:${String(next % 60).padStart(2, '0')}`;
			}
		}
	});

	/**
	 * Expose a value on a non-input element, so the first-login tour (which
	 * watches `#borrowDate`, `#purpose` and `#usageLocation` for a change) still
	 * sees the day strip and the choice buttons change.
	 */
	function exposeValue(node: HTMLElement, value: string) {
		(node as HTMLElement & { value?: string }).value = value;
		return {
			update(next: string) {
				(node as HTMLElement & { value?: string }).value = next;
			}
		};
	}

	// ── Steps ───────────────────────────────────────────────────────────────
	function getStepErrorCount(step: number): number {
		const keys: Record<number, string[]> = {
			1: ['items', 'obligations', 'pendingRequest'],
			2: ['borrowDate', 'borrowTime', 'returnTime', 'classCode'],
			3: ['purposeDetails'],
			4: ['terms']
		};
		return keys[step].filter((k) => errors[k]).length;
	}

	async function showStepTop() {
		await tick();
		const el = document.querySelector('.rqp .rsteps');
		if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
	}

	function handleStepNext() {
		const stepErrors: Record<string, string> = {};

		if (currentStep === 1) {
			if (selectedItems.length === 0) stepErrors.items = 'Add at least one piece of equipment';
			const none = selectedItems.filter((i) => i.available === 0 && !i.isrequired);
			if (none.length > 0) stepErrors.items = `Remove the equipment with none free: ${none.map((i) => i.name).join(', ')}`;
		} else if (currentStep === 2) {
			const dateError = borrowDateError();
			if (dateError) stepErrors.borrowDate = dateError;
			else {
				// Equipment was picked against the best day; now that a day is chosen,
				// check every line against that day.
				const shortfalls = selectedItems.filter((i) => {
					if (i.isrequired) return false;
					const f = freeOnDay(i, borrowDate);
					return f !== null && i.requestedQuantity > f;
				});
				if (shortfalls.length > 0) {
					stepErrors.borrowDate =
						`Not enough free on ${shortDayLabel(borrowDate)}: ` +
						shortfalls.map((i) => `${i.name} (${freeOn(i, borrowDate)} free, you asked for ${i.requestedQuantity})`).join(', ');
				}
			}
			if (!borrowTime) stepErrors.borrowTime = 'Pickup time is required';
			if (!returnTime) stepErrors.returnTime = 'Return time is required';
			if (borrowTime && returnTime) {
				const diff = minutesOf(returnTime) - minutesOf(borrowTime);
				if (diff <= 0) stepErrors.returnTime = 'Return time must be after pickup time';
				else if (diff < 60) stepErrors.returnTime = 'Borrow it for at least 1 hour';
			}
			if (!selectedClassCodeId) stepErrors.classCode = 'Choose the class this request is for';
			if (enrollmentError) stepErrors.classCode = "We couldn't check your classes. Retry above.";
			else if (hasNoEnrollment || (classCodesLoaded && availableClassCodes.length === 0))
				stepErrors.classCode = 'You must be enrolled in at least one class to send a request.';
		} else if (currentStep === 3) {
			if (!purposeDetails.trim()) stepErrors.purposeDetails = 'Tell us what the equipment is for';
			else if (buildPurposeText().length > PURPOSE_LIMIT)
				stepErrors.purposeDetails = `Purpose and notes together must be ${PURPOSE_LIMIT} characters or less`;
		}

		if (Object.keys(stepErrors).length > 0) {
			errors = { ...errors, ...stepErrors };
			const missing = Object.values(stepErrors);
			toastStore.error(missing.length === 1 ? missing[0] : `Please fix the following: ${missing.join(' · ')}`, 'Check this step');
			return;
		}

		const cleared = { ...errors };
		const keys: Record<number, string[]> = {
			1: ['items', 'obligations'],
			2: ['borrowDate', 'borrowTime', 'returnTime', 'classCode'],
			3: ['purposeDetails']
		};
		for (const k of keys[currentStep] ?? []) delete cleared[k];
		errors = cleared;

		if (currentStep < totalSteps) {
			currentStep++;
			void showStepTop();
		}
	}

	function handleStepBack() {
		if (currentStep > 1) {
			currentStep--;
			void showStepTop();
		}
	}

	function goToStep(step: number) {
		if (step < currentStep) {
			currentStep = step;
			void showStepTop();
		}
	}

	function borrowDateError(): string {
		if (!borrowDate) return 'Choose the day you will borrow it';
		if (borrowDate < minimumBorrowDate)
			return `Book at least two days ahead. The earliest day you can choose is ${shortDayLabel(minimumBorrowDate)}.`;
		if (borrowDate > maximumBorrowDate) return `Requests can be booked up to ${shortDayLabel(maximumBorrowDate)}.`;
		return '';
	}

	function pickDay(date: string) {
		borrowDate = date;
		if (errors.borrowDate) {
			const { borrowDate: _gone, ...rest } = errors;
			errors = rest;
		}
	}

	function pickLaterDate(value: string) {
		if (!value) return;
		if (value < minimumBorrowDate || value > maximumBorrowDate) {
			toastStore.error(
				value < minimumBorrowDate
					? `Book at least two days ahead. The earliest day is ${shortDayLabel(minimumBorrowDate)}.`
					: `Requests can be booked up to ${shortDayLabel(maximumBorrowDate)}.`,
				'Pick another day'
			);
			return;
		}
		pickDay(value);
	}

	// ── Catalog ─────────────────────────────────────────────────────────────
	function buildItemCode(item: CatalogItem): string {
		return item.id.slice(-6).toUpperCase();
	}

	function availableQuantityForItem(item: { quantity: number; donations?: number; currentCount?: number }): number {
		return item.currentCount ?? item.quantity + (item.donations ?? 0);
	}

	function toOption(item: CatalogItem): RequestItemOption {
		const availability = item.availability ?? undefined;
		const extra = item as unknown as { location?: string; isrequired?: boolean };
		return {
			id: item.id,
			name: item.name,
			code: buildItemCode(item),
			picture: item.picture,
			category: item.category || 'Uncategorized',
			available: bestAvailability(availability, availableQuantityForItem(item)),
			specification: item.specification || 'No specification provided',
			status: item.status,
			location: extra.location,
			isrequired: extra.isrequired || false,
			maxQuantityPerRequest: item.maxQuantityPerRequest,
			availability
		};
	}

	/** Fill the item lists from a catalog read (cache, server data or network). */
	function applyCatalogSnapshot(snapshot: CatalogResponse): void {
		const allItems = snapshot.items.map(toOption);
		// Required items always show, even with none free.
		requiredItems = allItems.filter((item) => item.isrequired === true);
		availableEquipment = allItems.filter((item) => item.available > 0 && !item.isrequired);
		catalogLoaded = true;
		isLoading = false;
	}

	let loadedDatesKey = '';
	/** Resolves true when the catalog loaded; false when it failed and the old list stands. */
	async function loadAvailableEquipment(options?: { forceRefresh?: boolean }): Promise<boolean> {
		const dates = [...catalogDates];
		try {
			// Every page: the server sends at most 200 items per read, and an item
			// missing here cannot be requested (and is pruned from the saved list).
			const response = await catalogAPI.getFullCatalog(catalogFilters(dates), {
				forceRefresh: options?.forceRefresh ?? false
			});
			loadedDatesKey = dates.join(',');
			applyCatalogSnapshot(response);
			// A fresh catalog is the only safe basis for dropping cart entries.
			await pruneUnavailableCartItems();
			syncSelectedItemsFromCart();
			return true;
		} catch (error) {
			console.error('Failed to load requestable equipment', error);
			toastStore.error('Unable to load the equipment right now. Check your connection and try again.', 'Could not load');
			return false;
		} finally {
			isLoading = false;
		}
	}

	/** Coalesce a burst of inventory events (a bulk edit, a donation) into one refresh. */
	function handleInventoryUpdate(): void {
		if (updateDebounceTimer) clearTimeout(updateDebounceTimer);
		updateDebounceTimer = setTimeout(() => {
			updateDebounceTimer = null;
			void refreshAfterInventoryChange();
		}, UPDATE_DEBOUNCE_MS);
	}

	/**
	 * Reload the catalog and reconcile the cart against it. Only entries that
	 * actually changed are touched, and the list updating in place is the
	 * feedback, so no toast is raised.
	 */
	async function refreshAfterInventoryChange(): Promise<void> {
		catalogAPI.invalidateCatalogCache();
		const previousRequiredIds = new Set(requiredItems.map((item) => item.id));
		const loaded = await loadAvailableEquipment({ forceRefresh: true });
		if (!loaded || destroyed) return;

		const currentRequiredIds = new Set(requiredItems.map((item) => item.id));
		const cartIds = new Set(get(requestCartItems).map((entry) => entry.itemId));
		try {
			// An item that stopped being required leaves the cart it was auto-added to.
			for (const itemId of previousRequiredIds) {
				if (!currentRequiredIds.has(itemId) && cartIds.has(itemId)) await requestCartStore.removeItem(itemId);
			}
			// A newly required item joins the cart, as it would on page load.
			for (const item of requiredItems) {
				if (!previousRequiredIds.has(item.id) && !cartIds.has(item.id)) {
					await requestCartStore.addItem({ itemId: item.id, name: item.name, maxQuantity: Math.max(1, item.available) });
				}
			}
		} catch (error) {
			console.error('[UPDATE] Failed to reconcile required items:', error);
		}
		syncSelectedItemsFromCart();
	}

	// ── Cart ────────────────────────────────────────────────────────────────
	function addItemToCart(item: RequestItemOption) {
		if (enrollmentError) {
			toastStore.error("We couldn't check your classes. Retry, then add it.", 'Could not check');
			return;
		}
		if (hasNoEnrollment || (classCodesLoaded && availableClassCodes.length === 0)) {
			toastStore.error('You must be enrolled in a class to add equipment.', 'Not enrolled');
			return;
		}
		if (selectedItems.some((i) => i.id === item.id)) return;
		void requestCartStore.addItem({ itemId: item.id, name: item.name, maxQuantity: item.available });
		syncSelectedItemsFromCart();
		if (errors.items) errors = { ...errors, items: '' };
		toastStore.success(`${item.name} added to your request`, 'Added');
	}

	function removeItemFromCart(itemId: string) {
		void requestCartStore.removeItem(itemId);
		selectedItems = selectedItems.filter((i) => i.id !== itemId);
	}

	function updateItemQuantity(itemId: string, value: string | number, element?: HTMLInputElement): void {
		const parsed = typeof value === 'number' ? value : Number.parseInt(value, 10);
		let finalQty = 1;

		selectedItems = selectedItems.map((item) => {
			if (item.id !== itemId) return item;
			if (!Number.isFinite(parsed)) return { ...item, requestedQuantity: 1 };
			const effectiveMax = maxFor(item);
			finalQty = Math.max(1, Math.min(effectiveMax, parsed));
			if (parsed > effectiveMax) {
				if (effectiveMax === MAX_PER_ITEM || (item.maxQuantityPerRequest && item.maxQuantityPerRequest <= item.available)) {
					toastStore.info(`Up to ${effectiveMax} ${item.name} per request`, 'Request limit');
				} else {
					toastStore.info(`Only ${item.available} ${item.name} free`, 'Limit reached');
				}
			}
			return { ...item, requestedQuantity: finalQty };
		});

		if (element) element.value = String(finalQty);
		const updated = selectedItems.find((i) => i.id === itemId);
		if (updated) void requestCartStore.setQuantity(itemId, updated.requestedQuantity);
	}

	/** − at one piece takes optional equipment out; required equipment stays at one. */
	function decrement(item: SelectedRequestItem) {
		if (item.requestedQuantity <= 1) {
			if (!item.isrequired) removeItemFromCart(item.id);
			return;
		}
		updateItemQuantity(item.id, item.requestedQuantity - 1);
	}

	function syncSelectedItemsFromCart(): void {
		const cartEntries = get(requestCartItems);
		const equipmentById = new Map([...availableEquipment, ...requiredItems].map((item) => [item.id, item]));
		if (cartEntries.length === 0) {
			selectedItems = [];
			return;
		}
		selectedItems = cartEntries
			.map((entry) => {
				const equipment = equipmentById.get(entry.itemId);
				if (!equipment) return null;
				return { ...equipment, requestedQuantity: Math.max(1, Math.min(maxFor(equipment), entry.quantity)) };
			})
			.filter((item): item is SelectedRequestItem => item !== null);
	}

	/**
	 * Drop cart entries the catalog no longer offers (archived, deleted or none
	 * free). Runs only right after a successful catalog load, so a stale or
	 * still-loading list can never empty a student's cart.
	 */
	async function pruneUnavailableCartItems(): Promise<void> {
		if (!get(requestCartInitialized)) return;
		const offeredIds = new Set([...availableEquipment, ...requiredItems].map((item) => item.id));
		const staleIds = get(requestCartItems)
			.map((entry) => entry.itemId)
			.filter((id) => !offeredIds.has(id) && !pruningItemIds.has(id));
		for (const itemId of staleIds) {
			pruningItemIds.add(itemId);
			try {
				await requestCartStore.removeItem(itemId);
			} catch (error) {
				console.error('[CART] Failed to drop unavailable item:', itemId, error);
			} finally {
				pruningItemIds.delete(itemId);
			}
		}
	}

	// Follow the saved list (this tab, other tabs, other devices).
	$effect(() => {
		const cartItems = $requestCartItems;
		if ((availableEquipment.length > 0 || requiredItems.length > 0) && !isLoading) {
			void cartItems;
			syncSelectedItemsFromCart();
		}
	});

	// ── Validation and sending ──────────────────────────────────────────────
	function validateForm() {
		const next: Record<string, string> = {};
		if (!selectedClassCodeId) next.classCode = 'Choose the class this request is for.';
		if (enrollmentError) next.classCode = "We couldn't check your classes. Retry above.";
		else if (hasNoEnrollment || availableClassCodes.length === 0)
			next.classCode = 'You must be enrolled in at least one class to send a request.';
		if (holdActive) next.obligations = 'Borrowing is on hold until the missing or damaged equipment is replaced.';
		if (openRecord) next.pendingRequest = 'You already have a request in progress. You can send a new one after it is returned.';
		if (hasLowTrust) next.pendingRequest = `Your trust score is ${trustScoreValue}. Below 60 you cannot send new requests until it recovers.`;
		if (selectedItems.length === 0) next.items = 'Add at least one piece of equipment';
		const none = selectedItems.filter((i) => i.available === 0 && !i.isrequired);
		if (none.length > 0) next.items = `Remove the equipment with none free: ${none.map((i) => i.name).join(', ')}`;
		if (selectedItems.some((i) => !Number.isInteger(i.requestedQuantity) || i.requestedQuantity <= 0 || i.requestedQuantity > maxFor(i)))
			next.items = `Each piece of equipment needs between 1 and ${MAX_PER_ITEM} (and no more than are free)`;
		const dateError = borrowDateError();
		if (dateError) next.borrowDate = dateError;
		if (!borrowTime) next.borrowTime = 'Pickup time is required';
		else if (minutesOf(borrowTime) < 8 * 60 || minutesOf(borrowTime) > 17 * 60)
			next.borrowTime = 'Pickup must be between 8:00 AM and 5:00 PM';
		if (!returnTime) next.returnTime = 'Return time is required';
		else if (minutesOf(returnTime) < 8 * 60 || minutesOf(returnTime) > 17 * 60)
			next.returnTime = 'Return must be between 8:00 AM and 5:00 PM';
		if (borrowTime && returnTime) {
			const diff = minutesOf(returnTime) - minutesOf(borrowTime);
			if (diff <= 0) next.returnTime = 'Return time must be after pickup time';
			else if (diff < 60) next.returnTime = 'Borrow it for at least 1 hour';
		}
		if (!purposeDetails.trim()) next.purposeDetails = 'Tell us what the equipment is for';
		if (buildPurposeText().length > PURPOSE_LIMIT)
			next.purposeDetails = `Purpose and notes together must be ${PURPOSE_LIMIT} characters or less`;
		if (!acknowledgeTerms) next.terms = 'Tick the box to agree to the terms and conditions';
		errors = next;
		return Object.keys(next).length === 0;
	}

	async function handleSubmit() {
		submitError = '';
		if (!validateForm()) {
			const values = Object.values(errors);
			toastStore.error(values.length === 1 ? values[0] : `Please fix the following: ${values.join(' · ')}`, 'Not sent yet');
			return;
		}

		// Practice run during the guided tour — do NOT create a real request.
		if (get(practiceMode)) {
			toastStore.success(
				"That's exactly how you send a request. This was a practice run during the tour, so nothing was actually sent.",
				'Practice mode'
			);
			return;
		}

		if (browser && !navigator.onLine) {
			submitError = 'You are offline. Nothing was sent. Connect to the internet, then press Send request again.';
			return;
		}

		isSubmitting = true;
		try {
			await borrowRequestsAPI.create({
				items: selectedItems.map((item) => ({ itemId: item.id, quantity: item.requestedQuantity })),
				purpose: buildPurposeText(),
				usageLocation,
				borrowDate: `${borrowDate}T${borrowTime}:00`,
				returnDate: `${borrowDate}T${returnTime}:00`,
				classCodeId: selectedClassCodeId
			});
			void requestCartStore.clear();
			toastStore.success('Your instructor will review it. You can follow it on this page.', 'Request sent');
			currentStep = 1;
			acknowledgeTerms = false;
			purposeDetails = '';
			notes = '';
			await refreshRequests(true);
			window.scrollTo({ top: 0 });
		} catch (error) {
			const message = error instanceof Error ? error.message : 'The request could not be sent. Please try again.';
			submitError = message;
			if (/request in progress/i.test(message)) {
				// One request at a time: show the one that is open.
				await refreshRequests(true);
			} else if (/replacement|obligation/i.test(message)) {
				await refreshRequests(true);
			} else if (/book at least|booked up to|earliest day/i.test(message)) {
				errors = { ...errors, borrowDate: message };
			} else if (/available on/i.test(message)) {
				errors = { ...errors, borrowDate: message };
			}
			toastStore.error(message, 'Not sent');
		} finally {
			isSubmitting = false;
		}
	}

	async function resetForm() {
		showResetDialog = false;
		await requestCartStore.clear();
		for (const item of requiredItems) {
			await requestCartStore.addItem({ itemId: item.id, name: item.name, maxQuantity: Math.max(1, item.available) });
		}
		syncSelectedItemsFromCart();
		purpose = 'lab-exercise';
		purposeDetails = '';
		usageLocation = 'school';
		borrowDate = minimumBorrowDate;
		borrowTime = '08:00';
		returnTime = '17:00';
		notes = '';
		acknowledgeTerms = false;
		selectedClassCodeId = availableClassCodes.length === 1 ? availableClassCodes[0].id : '';
		errors = {};
		submitError = '';
		currentStep = 1;
	}

	// ── Gates ───────────────────────────────────────────────────────────────
	async function loadTrustScoreStatus(): Promise<void> {
		try {
			applyTrustScore(await statisticsAPI.get({ period: '180d' }));
		} catch (err) {
			// Fail open: do not restrict requests if stats cannot be read.
			trustScoreValue = null;
			hasLowTrust = false;
			console.error('[TRUST] Failed to load trust score:', err);
		}
	}

	function applyTrustScore(data: StudentStatisticsData): void {
		trustScoreValue = data.trustScore?.score ?? null;
		hasLowTrust = typeof trustScoreValue === 'number' && trustScoreValue < 60;
	}

	{
		const stats = statisticsAPI.peek('180d');
		if (stats) applyTrustScore(stats);
	}

	/** Classes the student is enrolled in; a request must name one. */
	async function loadStudentClassCodes() {
		loadingClassCodes = true;
		hasNoEnrollment = false;
		enrollmentError = false;
		try {
			const response = await fetch(MY_CLASSES_URL, {
				method: 'GET',
				credentials: 'include',
				headers: { 'Content-Type': 'application/json' }
			});
			if (!response.ok) throw new Error('Failed to fetch class codes');
			const data = await response.json();
			availableClassCodes = data.classCodes || [];
			if (availableClassCodes.length === 0) {
				hasNoEnrollment = true;
				errors = { ...errors, classCode: 'You must be enrolled in at least one class to send a request.' };
			} else if (availableClassCodes.length === 1) {
				selectedClassCodeId = availableClassCodes[0].id;
			}
		} catch (error) {
			console.error('[CLASS-CODES] Failed to load class codes:', error);
			// A failed check says nothing about enrollment; the class card offers a retry.
			enrollmentError = true;
		} finally {
			loadingClassCodes = false;
			classCodesLoaded = true;
		}
	}

	async function loadBookingWindow() {
		try {
			const settings = await getBorrowSettings();
			if (typeof settings.maxAdvanceDays === 'number') maxAdvanceDays = settings.maxAdvanceDays;
		} catch (err) {
			// Keep the default (7 days); the server enforces the real window anyway.
			console.error('[SETTINGS] Failed to load the booking window:', err);
		}
	}

	// ── Requests: read, keep current, act ───────────────────────────────────
	let refreshInFlight = false;
	let refreshAgain = false;
	let refreshTimer: ReturnType<typeof setTimeout> | null = null;

	/**
	 * Read the student's latest requests and anything owed. The list read is
	 * cached and marked stale by the realtime hub, so a plain call only goes to
	 * the network when something changed.
	 */
	async function refreshRequests(force = false): Promise<void> {
		if (refreshInFlight) {
			refreshAgain = true;
			return;
		}
		refreshInFlight = true;
		try {
			if (force) borrowRequestsAPI.invalidateCache();
			const [list, ob, miss] = await Promise.allSettled([
				borrowRequestsAPI.list({}, { forceRefresh: force }),
				replacementObligationsAPI.getObligations({ status: 'pending', limit: 20 }, { forceRefresh: force }),
				borrowRequestsAPI.list({ status: 'missing', limit: 1 }, { forceRefresh: force })
			]);
			if (list.status === 'fulfilled') {
				records = list.value.requests;
				recordsKnown = true;
			} else if (!recordsKnown) {
				// Cannot tell: fall back to the form; the server still refuses a second request.
				recordsKnown = true;
				console.error('[REQUESTS] Failed to load your requests:', list.reason);
			}
			// Fail open on the hold checks, like before.
			if (ob.status === 'fulfilled') owed = ob.value.obligations ?? [];
			if (miss.status === 'fulfilled') missingRecord = miss.value.requests[0] ?? null;
		} finally {
			refreshInFlight = false;
			if (refreshAgain) {
				refreshAgain = false;
				await refreshRequests();
			}
		}
	}

	function scheduleRefresh(): void {
		if (refreshTimer !== null) clearTimeout(refreshTimer);
		refreshTimer = setTimeout(() => {
			refreshTimer = null;
			void refreshRequests();
		}, 250);
	}

	// The request a hold comes from may be older than the latest list.
	$effect(() => {
		const id = owed[0]?.borrowRequestId;
		if (!browser || !id || missingRecord || records.some((r) => r.id === id) || fetchedHoldRecord?.id === id) return;
		void borrowRequestsAPI
			.getById(id)
			.then((r) => (fetchedHoldRecord = r))
			.catch(() => {});
	});

	// The QR code holds the request id the custodian scans at pickup and return.
	let qrFor = '';
	$effect(() => {
		const id = view?.showQr ? view.record?.id : null;
		if (!browser || !id || id === qrFor) return;
		qrFor = id;
		qrDataUrl = null;
		QRCode.toDataURL(id, { width: 480, margin: 1, color: { dark: '#111827', light: '#ffffff' }, errorCorrectionLevel: 'H' })
			.then((url) => {
				if (qrFor === id) qrDataUrl = url;
			})
			.catch(() => {});
	});

	async function confirmCancel() {
		const r = view?.record;
		if (!r || actionBusy) return;
		actionBusy = true;
		try {
			await borrowRequestsAPI.cancel(r.id);
			showCancelDialog = false;
			toastStore.success(`${requestCode(r.id)} was cancelled. You can send a new request now.`, 'Cancelled');
			await refreshRequests(true);
		} catch (error) {
			toastStore.error(error instanceof Error ? error.message : 'Please try again.', 'Could not cancel');
		} finally {
			actionBusy = false;
		}
	}

	function openAppeal() {
		const r = view?.record;
		if (!r || !view?.canAppeal) {
			toastStore.error('Appeals are unavailable because the requested borrow date has passed.');
			return;
		}
		appealReason = '';
		showAppealDialog = true;
	}

	async function submitAppeal() {
		const r = view?.record;
		if (!r || actionBusy) return;
		const reason = appealReason.trim();
		if (reason.length < APPEAL_MIN) {
			toastStore.error(`Please explain a little more (at least ${APPEAL_MIN} characters).`);
			return;
		}
		actionBusy = true;
		try {
			await borrowRequestsAPI.appeal(r.id, reason.slice(0, APPEAL_MAX));
			showAppealDialog = false;
			toastStore.success('Your appeal was sent. Your instructor will look at it again.', 'Appeal sent');
			await refreshRequests(true);
		} catch (error) {
			toastStore.error(error instanceof Error ? error.message : 'Please try again.', 'Could not send the appeal');
		} finally {
			actionBusy = false;
		}
	}

	function startNewRequest() {
		const id = view?.record?.id;
		if (!id) return;
		dismissedId = id;
		try {
			localStorage.setItem(DISMISS_KEY, id);
		} catch {
			/* private mode: it simply shows again next visit */
		}
		window.scrollTo({ top: 0 });
	}

	// ── Deep links (?id= from notifications and the old "My requests" page) ──
	let deepLinkHandled = false;
	$effect(() => {
		if (!browser || deepLinkHandled || !recordsKnown) return;
		const url = get(page).url;
		const id = url.searchParams.get('id') ?? url.searchParams.get('requestId');
		deepLinkHandled = true;
		if (!id) return;
		if (view?.record?.id === id) {
			history.replaceState(history.state, '', url.pathname);
			return;
		}
		// A finished request lives in History.
		void goto(`/student/account/history?id=${encodeURIComponent(id)}`, { replaceState: true });
	});

	// ── Start the form only when it is shown ────────────────────────────────
	let formStarted = false;
	$effect(() => {
		if (!browser || mode !== 'form' || formStarted) return;
		formStarted = true;
		void startForm();
	});

	// A later date outside the strip needs its own availability.
	$effect(() => {
		const key = catalogDates.join(',');
		if (!browser || !formStarted || !loadedDatesKey || key === loadedDatesKey) return;
		void loadAvailableEquipment();
	});

	async function addRequiredItemsToCart() {
		// Only when the saved list actually loaded: an unknown list looks empty,
		// and re-adding an item the student has raises its quantity on the server.
		if (requiredItems.length === 0 || !get(requestCartInitialized)) return;
		const current = get(requestCartItems);
		for (const item of requiredItems) {
			if (!current.some((c) => c.itemId === item.id)) {
				await requestCartStore.addItem({ itemId: item.id, name: item.name, maxQuantity: Math.max(1, item.available) });
			}
		}
	}

	async function startForm() {
		const cached = catalogAPI.peekFullCatalog(catalogFilters([...catalogDates]));
		if (cached) {
			// Instant render from the cache, then revalidate in the background.
			applyCatalogSnapshot(cached);
			loadedDatesKey = catalogDates.join(',');
		}

		try {
			// The saved list first, so required items are never added twice.
			await requestCartStore.init();
		} catch (error) {
			console.error('[MOUNT] Failed to initialize cart:', error);
		}

		await Promise.all([loadStudentClassCodes(), loadTrustScoreStatus(), loadBookingWindow()]);
		if (destroyed) return;

		if (cached) {
			await addRequiredItemsToCart();
			syncSelectedItemsFromCart();
			// Resolves from cache unless the realtime hub has flagged a change.
			void loadAvailableEquipment();
		} else {
			await loadAvailableEquipment();
			await addRequiredItemsToCart();
			syncSelectedItemsFromCart();
		}

		// Equipment chosen in the catalog (?itemId=).
		const itemId = get(page).url.searchParams.get('itemId');
		if (itemId) {
			const pre = [...availableEquipment, ...requiredItems].find((item) => item.id === itemId);
			if (pre && !get(requestCartItems).some((c) => c.itemId === pre.id)) {
				await requestCartStore.addItem({ itemId: pre.id, name: pre.name, maxQuantity: pre.available });
				syncSelectedItemsFromCart();
			}
		}

		// The page may have been left while the requests above were in flight.
		if (destroyed) return;

		// Real-time inventory changes (items created, edited, archived, restored,
		// deleted, or marked required) refresh what can be requested.
		const supportedActions = new Set(['item_created', 'item_updated', 'item_archived', 'item_restored', 'item_deleted']);
		inventoryUnsubscribe = subscribeToInventoryChanges(
			(event) => {
				if (event.entityType === 'item' && supportedActions.has(event.action)) handleInventoryUpdate();
			},
			{
				onConnect: () => {
					sseConnected = true;
					sseReconnecting = false;
				},
				onDisconnect: () => {
					sseConnected = false;
				},
				onError: () => {
					sseConnected = false;
					sseReconnecting = true;
				}
			}
		);
		// Donations change what is free. Only a real change refreshes: this also
		// fires on every reconnect, which is not news.
		donationSSEUnsubscribe = donationsAPI.subscribeToChanges((event) => {
			if (event?.reason !== 'change') return;
			handleInventoryUpdate();
		});
	}

	onMount(() => {
		try {
			dismissedId = localStorage.getItem(DISMISS_KEY);
		} catch {
			dismissedId = null;
		}

		void refreshRequests();
		if (availableClassCodes.length === 0) {
			// Class names for the tracker's facts; the form reads them again itself.
			void fetch(MY_CLASSES_URL, { credentials: 'include' })
				.then((r) => (r.ok ? r.json() : null))
				.then((d) => {
					if (d?.classCodes && availableClassCodes.length === 0) availableClassCodes = d.classCodes;
				})
				.catch(() => {});
		}
		// Which equipment the class requires, for the tracker's equipment notes.
		void catalogAPI
			.getCatalog({ required: 'required', availability: 'all', sortBy: 'name', page: 1, limit: 100 })
			.then((res) => (trackerRequiredIds = new Set(res.items.map((i) => i.id))))
			.catch(() => {});
		const unsubscribeRequests = borrowRequestsAPI.subscribeToChanges(() => scheduleRefresh());
		const clockTimer = setInterval(() => (clock = Date.now()), 60_000);
		const onFocus = () => void refreshRequests();
		const onVisible = () => {
			if (document.visibilityState === 'visible') void refreshRequests();
		};
		window.addEventListener('focus', onFocus);
		document.addEventListener('visibilitychange', onVisible);

		return () => {
			destroyed = true;
			unsubscribeRequests();
			clearInterval(clockTimer);
			if (refreshTimer !== null) clearTimeout(refreshTimer);
			if (updateDebounceTimer) clearTimeout(updateDebounceTimer);
			window.removeEventListener('focus', onFocus);
			document.removeEventListener('visibilitychange', onVisible);
			inventoryUnsubscribe();
			donationSSEUnsubscribe?.();
			donationSSEUnsubscribe = null;
		};
	});
</script>

<svelte:head>
	<title>Request equipment - Student Portal</title>
</svelte:head>

<svelte:window
	onkeydown={(e) => {
		if (e.key === 'Escape' && previewPhoto) previewPhoto = null;
	}}
/>

{#snippet photo(id: string, name: string, picture: string | undefined | null, size: number)}
	<button type="button" class="eph" style="--s:{size}px" aria-label="See the details of {name}" onclick={(e) => { e.stopPropagation(); openEquipment(id); }}>
		{#if picture}<img src={sizedItemImage(picture, size)} alt="" loading="lazy" />{:else}<ItemImagePlaceholder size={size < 32 ? 'xs' : 'sm'} />{/if}
	</button>
{/snippet}

{#snippet qtyCtl(item: SelectedRequestItem)}
	<div class="qline">
		<div class="qtyc" role="group" aria-label="How many {item.name}">
			<button
				type="button"
				aria-label="Less"
				disabled={item.isrequired && item.requestedQuantity <= 1}
				onclick={() => decrement(item)}>−</button
			>
			<input
				type="number"
				inputmode="numeric"
				min="1"
				max={maxFor(item)}
				value={item.requestedQuantity}
				aria-label="How many"
				onchange={(e) => updateItemQuantity(item.id, e.currentTarget.value, e.currentTarget)}
			/>
			<button
				type="button"
				aria-label="More"
				disabled={item.requestedQuantity >= maxFor(item)}
				onclick={() => updateItemQuantity(item.id, item.requestedQuantity + 1)}>+</button
			>
		</div>
		{#if item.isrequired}
			<span class="qreq" title="Required for your class, so it stays in your request" aria-label="Required for your class"><Lock size={14} /></span>
		{:else}
			<button type="button" class="qrm" aria-label="Remove {item.name}" title="Remove" onclick={() => removeItemFromCart(item.id)}><Trash2 size={15} /></button>
		{/if}
	</div>
{/snippet}

<div class="rd rqp w-full min-w-0">
	{#if mode === 'loading'}
		<div class="top">
			<div>
				<h1 data-tour="student-request-header">Request equipment</h1>
				<p class="sub">Checking for a request in progress…</p>
			</div>
		</div>
		<div class="skel" style="height:140px;margin-bottom:14px"></div>
		<div class="skel" style="height:96px;margin-bottom:18px"></div>
		<div class="skel" style="height:260px"></div>
	{:else if mode === 'tracker' && view}
		<RequestTracker
			{view}
			busy={actionBusy}
			onCancel={() => (showCancelDialog = true)}
			onAppeal={openAppeal}
			onStartNew={startNewRequest}
			onShowQr={() => (showQrModal = true)}
			onReplaceHelp={() => (showReplaceDialog = true)}
		/>
	{:else}
		{#if lastReturned}
			<div class="callout ok">
				<Check size={18} />
				<span
					><a class="mono" href="/student/account/history?id={lastReturned.id}">{requestCode(lastReturned.id)}</a>
					<b>was returned{lastReturned.status === 'returned' ? ' in good condition' : ' and settled'}.</b> You can send your next request. One request at a
					time.</span
				>
				<a class="btn sm" href="/student/account/history">See it in History</a>
			</div>
		{/if}

		<div class="top">
			<div>
				<h1 data-tour="student-request-header">Request equipment</h1>
				<p class="sub">Four short steps. Nothing is sent until you press Send request.</p>
			</div>
			<div class="acts">
				<a class="btn" href="/student/catalog">Browse the catalog</a>
			</div>
		</div>

		{#if hasNoEnrollment}
			<div class="callout danger" role="alert">
				<TriangleAlert size={18} />
				<span><b>You are not enrolled in a class.</b> You must be enrolled in at least one class to request equipment. Ask your instructor or the administrator to add you.</span>
			</div>
		{/if}
		{#if hasLowTrust}
			<div class="callout danger" role="alert">
				<TriangleAlert size={18} />
				<span><b>Borrowing is paused.</b> Your trust score is {trustScoreValue}. Below 60 you cannot send new requests until it recovers.</span>
				<a class="btn sm" href="/student/rules">How it works</a>
			</div>
		{/if}

		<ol class="rsteps" data-tour="student-request-stepper">
			{#each requestSteps as step (step.number)}
				<li class={step.number === currentStep ? 'on' : step.number < currentStep ? 'done' : ''}>
					<button type="button" disabled={step.number >= currentStep} onclick={() => goToStep(step.number)} aria-current={step.number === currentStep ? 'step' : undefined}>
						<span class="sn">{#if step.number < currentStep}<Check size={13} strokeWidth={3} />{:else}{step.number}{/if}</span>
						<div><b>{step.title}</b><small>{step.description}</small></div>
						{#if getStepErrorCount(step.number) > 0}<span class="serr" aria-label="Needs attention">!</span>{/if}
					</button>
				</li>
			{/each}
		</ol>

		{#if currentStep === 1}
			<div class="card" data-tour="request-items-section">
				<div class="ch">
					<div class="cht">
						<h3 data-tour="student-request-items">Your equipment</h3>
						<p class="csub">{totalPieces} {totalPieces === 1 ? 'piece' : 'pieces'} of {selectedItems.length} equipment</p>
					</div>
					<button type="button" class="btn" onclick={() => (showItemSelector = true)}><Search size={15} />Add equipment</button>
				</div>
				{#if isLoading && selectedItems.length === 0}
					{#each [1, 2, 3] as n (n)}<div class="skel" style="height:62px;margin-bottom:8px"></div>{/each}
				{:else if selectedItems.length > 0}
					{#each pageOf(selectedItems, itemsPage) as item (item.id)}
						<div class="pickrow {item.available === 0 && !item.isrequired ? 'out' : ''}">
							{@render photo(item.id, item.name, item.picture, 44)}
							<div class="pt">
								<b>{item.name}{#if item.isrequired}<span class="badge t-violet">Required</span>{/if}</b>
								<small>
									{#if item.available === 0 && !item.isrequired}
										<span class="c-red">None free on the days you can book. Remove it to continue.</span>
									{:else}
										up to {maxFor(item)} allowed · {freeOn(item, borrowDate)} free on {shortDayLabel(borrowDate)}
									{/if}
								</small>
							</div>
							{@render qtyCtl(item)}
						</div>
					{/each}
					{#if selectedItems.length > PER_PAGE}
						<div class="eqfoot"><ListFoot page={itemsPage} total={selectedItems.length} per={PER_PAGE} note="" onpage={(n) => (itemsPage = n)} /></div>
					{/if}
				{:else}
					<p class="empty">No equipment yet. Press Add equipment, or pick from the <a class="link" href="/student/catalog">catalog</a>.</p>
				{/if}
				{#if requiredItems.length > 0 && selectedItems.some((i) => i.isrequired)}
					<p class="tnote"><Lock size={13} />Required equipment for your class was added for you. You can change how many, but not remove it.</p>
				{/if}
				{#if errors.items}<p class="req-err">{errors.items}</p>{/if}
			</div>
		{/if}

		{#if currentStep === 2}
			<div class="grid2 mt0">
				<div class="card" style="grid-column:1/-1" data-tour="borrow-date-calendar">
					<h3 data-tour="student-request-period">Which day?</h3>
					<p class="s">The earliest you can book is <b>{shortDayLabel(minimumBorrowDate)}</b>, the day after tomorrow.</p>
					<div
						class="dstrip"
						id="borrowDate"
						role="radiogroup"
						aria-label="Borrow day"
						style="--n:{stripDays.length}"
						use:exposeValue={borrowDate}
					>
						{#each stripDays as d, i (d)}
							{@const dt = parseDay(d)}
							{@const wd = dt.toLocaleDateString('en-US', { weekday: 'short' })}
							{#if d < minimumBorrowDate}
								<div class="dday off" title={i === 0 ? 'Same-day requests are not allowed' : 'Book at least two days ahead'}>
									<small>{wd}</small><b>{dt.getDate()}</b><span>{i === 0 ? 'Today' : 'Too soon'}</span>
								</div>
							{:else}
								{@const st = dayStatus(d)}
								<button
									type="button"
									class="dday {st.kind} {borrowDate === d ? 'on' : ''}"
									role="radio"
									aria-checked={borrowDate === d}
									aria-label="{shortDayLabel(d)}: {st.note}"
									onclick={() => pickDay(d)}
								>
									<small>{wd}</small><b>{dt.getDate()}</b><span>{st.note}</span>
								</button>
							{/if}
						{/each}
					</div>
					<label class="dlater">
						<Clock size={14} />Later date
						<input
							type="date"
							min={minimumBorrowDate}
							max={maximumBorrowDate}
							value={stripBookable.includes(borrowDate) ? '' : borrowDate}
							aria-label="Pick a later date"
							onchange={(e) => pickLaterDate(e.currentTarget.value)}
						/>
					</label>
					{#if borrowDate && chosenDay}
						<p class="dsel {chosenDay.kind}">
							{#if chosenDay.kind === 'ok'}<Check size={14} />{:else}<TriangleAlert size={14} />{/if}
							<span><b>{shortDayLabel(borrowDate)}:</b> {chosenDay.detail}</span>
						</p>
					{/if}
					{#if errors.borrowDate}<p class="req-err">{errors.borrowDate}</p>{/if}
					<div class="form" style="margin-top:14px" data-tour="time-dropdown">
						<label class="fld">
							<span>Pickup time</span>
							<select id="borrowTimeBtn" bind:value={borrowTime} onchange={() => (borrowTime = clampToOperatingHours(borrowTime))} class={errors.borrowTime ? 'bad' : ''}>
								{#each PICKUP_OPTIONS as t (t)}<option value={t}>{formatTimeTo12Hour(t)}</option>{/each}
							</select>
							{#if errors.borrowTime}<small class="err">{errors.borrowTime}</small>{/if}
						</label>
						<label class="fld">
							<span>Return time</span>
							<select id="returnTimeBtn" bind:value={returnTime} onchange={() => (returnTime = clampToOperatingHours(returnTime))} class={errors.returnTime ? 'bad' : ''}>
								{#each RETURN_OPTIONS as t (t)}<option value={t} disabled={minutesOf(t) < minutesOf(borrowTime) + 60}>{formatTimeTo12Hour(t)}</option>{/each}
							</select>
							{#if errors.returnTime}<small class="err">{errors.returnTime}</small>{/if}
						</label>
					</div>
					<p class="tnote"><Clock size={14} />Between {formatTimeTo12Hour(borrowTime)} and {formatTimeTo12Hour(returnTime)}{durationText ? ` · ${durationText}` : ''}</p>
				</div>

				<div class="card" data-tour="student-request-classcode">
					<h3>Which class?</h3>
					<p class="s">Your instructor for this class approves the request.</p>
					{#if loadingClassCodes && availableClassCodes.length === 0}
						<div class="opts col">{#each [1, 2] as n (n)}<div class="skel" style="height:58px"></div>{/each}</div>
					{:else if availableClassCodes.length > 0}
						{#if availableClassCodes.length > 6}
							<div class="tools" style="margin:12px 0 0">
								<label class="search"><Search size={16} /><input type="search" placeholder="Search your classes" bind:value={classSearchQuery} /></label>
							</div>
						{/if}
						<div class="opts col" role="radiogroup" aria-label="Class">
							{#each filteredClassCodes as c (c.id)}
								{@const who = instructorByClass.get(String(c.id))}
								<button
									type="button"
									class="opt {selectedClassCodeId === c.id ? 'on' : ''}"
									role="radio"
									aria-checked={selectedClassCodeId === c.id}
									onclick={() => {
										selectedClassCodeId = c.id;
										if (errors.classCode) {
											const { classCode: _gone, ...rest } = errors;
											errors = rest;
										}
									}}
								>
									<b>{c.courseCode}{c.section ? ` · ${c.section}` : ''}</b>
									<small>{c.courseName}{who ? ` · ${who}` : ` · ${c.semester} ${c.academicYear}`}</small>
								</button>
							{:else}
								<p class="s">No class matches “{classSearchQuery}”.</p>
							{/each}
						</div>
					{:else if enrollmentError}
						<div class="callout" role="alert" style="margin:12px 0 0">
							<TriangleAlert size={18} />
							<span><b>We couldn't check your classes.</b> This is usually a connection problem, not a problem with your enrollment.</span>
							<button type="button" class="btn sm" onclick={() => void loadStudentClassCodes()}><RotateCcw size={14} />Retry</button>
						</div>
					{:else if classCodesLoaded}
						<div class="callout danger" style="margin:12px 0 0">
							<TriangleAlert size={18} />
							<span>You are not enrolled in any class yet, so you cannot send a request. Ask your instructor to add you.</span>
						</div>
					{/if}
					{#if errors.classCode}<p class="req-err">{errors.classCode}</p>{/if}
				</div>
			</div>
		{/if}

		{#if currentStep === 3}
			<div class="card">
				<h3>What is it for?</h3>
				<div class="form" style="margin-top:6px">
					<div class="fld full">
						<span id="purpose-label">Purpose</span>
						<div class="seg" id="purpose" role="radiogroup" aria-labelledby="purpose-label" use:exposeValue={purpose}>
							{#each purposeOptions as o (o.value)}
								<button type="button" role="radio" aria-checked={purpose === o.value} class={purpose === o.value ? 'on' : ''} onclick={() => (purpose = o.value)}>{o.short}</button>
							{/each}
						</div>
					</div>
					<div class="fld full">
						<span id="where-label">Where will you use it?</span>
						<div class="seg" id="usageLocation" role="radiogroup" aria-labelledby="where-label" use:exposeValue={usageLocation}>
							<button type="button" role="radio" aria-checked={usageLocation === 'school'} class={usageLocation === 'school' ? 'on' : ''} onclick={() => (usageLocation = 'school')}>In school</button>
							<button type="button" role="radio" aria-checked={usageLocation === 'outdoor'} class={usageLocation === 'outdoor' ? 'on' : ''} onclick={() => (usageLocation = 'outdoor')}>Outside school</button>
						</div>
					</div>
					<label class="fld full">
						<span>Tell us more</span>
						<textarea
							id="purposeDetails"
							rows="3"
							bind:value={purposeDetails}
							placeholder="e.g. Knife skills practical for the vegetable cuts lab"
							class={errors.purposeDetails || typedChars > charLimit ? 'bad' : ''}
						></textarea>
						<small class={typedChars > charLimit ? 'err' : ''}>Required · {typedChars} of {charLimit} characters, together with the notes</small>
						{#if errors.purposeDetails}<small class="err">{errors.purposeDetails}</small>{/if}
					</label>
					<label class="fld full">
						<span>Notes for the custodian (optional)</span>
						<textarea id="notes" rows="3" bind:value={notes} placeholder="Anything the custodian should know" class={typedChars > charLimit ? 'bad' : ''}></textarea>
					</label>
				</div>
			</div>
		{/if}

		{#if currentStep === 4}
			{#if submitError}
				<div class="callout danger" role="alert">
					<TriangleAlert size={18} />
					<span><b>Not sent.</b> {submitError}</span>
				</div>
			{/if}
			{#if errors.pendingRequest || errors.obligations}
				<div class="callout danger" role="alert">
					<TriangleAlert size={18} />
					<span>{errors.pendingRequest || errors.obligations}</span>
				</div>
			{/if}
			<div class="grid2 mt0" data-tour="review-details">
				<div class="card" data-tour="review-items">
					<div class="ch">
						<h3 data-tour="student-request-items">Equipment</h3>
						<button type="button" class="link" onclick={() => goToStep(1)}>Change</button>
					</div>
					{#each pageOf(selectedItems, reviewPage) as item (item.id)}
						<div class="srow">
							<span class="eqi">{@render photo(item.id, item.name, item.picture, 32)}<span class="eqt"><span class="eqn">{item.name}</span></span></span>
							<b>× {item.requestedQuantity}</b>
						</div>
					{:else}
						<p class="empty">No equipment yet.</p>
					{/each}
					{#if selectedItems.length > PER_PAGE}
						<div class="eqfoot"><ListFoot page={reviewPage} total={selectedItems.length} per={PER_PAGE} note="" onpage={(n) => (reviewPage = n)} /></div>
					{/if}
				</div>
				<div class="card" data-tour="review-summary">
					<div class="ch">
						<h3>Details</h3>
						<button type="button" class="link" onclick={() => goToStep(2)}>Change</button>
					</div>
					<dl class="pfacts">
						<div><dt>Day</dt><dd>{shortDayLabel(borrowDate)}</dd></div>
						<div><dt>Time</dt><dd>{formatTimeTo12Hour(borrowTime)} – {formatTimeTo12Hour(returnTime)}</dd></div>
						<div data-tour="review-classcode"><dt>Class</dt><dd>{selectedClass ? `${selectedClass.courseCode}${selectedClass.section ? ` · ${selectedClass.section}` : ''}` : '—'}</dd></div>
						{#if selectedClass && instructorByClass.get(String(selectedClass.id))}
							<div><dt>Instructor</dt><dd>{instructorByClass.get(String(selectedClass.id))}</dd></div>
						{/if}
						<div data-tour="review-purpose"><dt>Purpose</dt><dd>{purposeOptions.find((o) => o.value === purpose)?.short}{purposeDetails.trim() ? ` · ${purposeDetails.trim()}` : ''}</dd></div>
						<div><dt>Used</dt><dd>{usageLocation === 'school' ? 'In school' : 'Outside school'}</dd></div>
						{#if notes.trim()}
							<div data-tour="review-notes"><dt>Notes</dt><dd>{notes.trim()}</dd></div>
						{/if}
					</dl>
				</div>
			</div>
			<div class="card" style="margin-top:16px" data-tour="review-terms">
				<h3>Before you send</h3>
				<ul class="plines">
					<li>You are responsible for every piece until the custodian checks it back in.</li>
					<li>Return everything on time. Late returns lower your trust score and put borrowing on hold.</li>
					<li>Missing or damaged equipment must be replaced, and may lead to disciplinary action.</li>
					<li>Equipment is for school use only.</li>
				</ul>
				<label class="agree">
					<input
						type="checkbox"
						data-tour="terms-checkbox"
						bind:checked={acknowledgeTerms}
						onchange={() => {
							if (acknowledgeTerms && errors.terms) {
								const { terms: _gone, ...rest } = errors;
								errors = rest;
							}
						}}
					/>
					I have read and agree to the
					<button type="button" class="link" onclick={() => (showTermsModal = true)}>terms and conditions</button>
				</label>
				{#if errors.terms}<p class="req-err">{errors.terms}</p>{/if}
			</div>
		{/if}

		<div class="rfoot">
			{#if currentStep > 1}
				<button type="button" class="btn" onclick={handleStepBack}><ChevronLeft size={15} />Back</button>
			{:else}
				<span></span>
			{/if}
			<span class="rmid">
				<span class="s">Step {currentStep} of {totalSteps}</span>
				{#if currentStep > 1}<button type="button" class="link" aria-label="Start over" title="Start over" onclick={() => (showResetDialog = true)}><RotateCcw size={13} /><span class="rlbl">Start over</span></button>{/if}
			</span>
			{#if currentStep < totalSteps}
				<button type="button" class="btn primary" data-tour="student-request-continue" onclick={handleStepNext}>Continue<ChevronRight size={15} /></button>
			{:else}
				<button
					type="button"
					class="btn primary"
					data-tour="student-request-submit"
					onclick={handleSubmit}
					disabled={isSubmitting || hasNoEnrollment || enrollmentError || hasLowTrust}
				>
					<Check size={15} />{isSubmitting ? 'Sending…' : 'Send request'}
				</button>
			{/if}
		</div>
		{#if sseReconnecting && !sseConnected}
			<p class="tnote" role="status"><Info size={13} />Reconnecting to live updates. What is free may be a few seconds old.</p>
		{/if}
	{/if}

	<!-- Add equipment (preview st_pick) -->
	<Dialog open={showItemSelector} size="wide" title="Add equipment" subtitle="Click equipment to add it to your request." onclose={() => (showItemSelector = false)}>
		{#snippet icon()}<Plus size={20} />{/snippet}
		<div class="tools" style="margin:0">
			<label class="search"><Search size={16} /><input type="search" placeholder="Search by name, category or size" bind:value={searchQuery} /></label>
			<select bind:value={selectedCategoryFilter} aria-label="Category">
				<option value="all">All categories</option>
				{#each categories as c (c)}<option value={c}>{c}</option>{/each}
			</select>
			<select bind:value={sortBy} aria-label="Sort">
				<option value="name">Sort by name</option>
				<option value="category">Sort by category</option>
				<option value="availability">Most free first</option>
			</select>
		</div>
		<div class="picklist2">
			{#if isLoading && availableEquipment.length === 0}
				{#each [1, 2, 3, 4] as n (n)}<div class="skel" style="height:58px;margin-bottom:6px"></div>{/each}
			{:else}
				{#each pageOf(filteredEquipment, pickPage) as item (item.id)}
					{@const added = selectedItems.some((s) => s.id === item.id)}
					<div
						class="pickrow {added ? 'added' : ''}"
						role="button"
						tabindex="0"
						onclick={() => addItemToCart(item)}
						onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), addItemToCart(item))}
					>
						{@render photo(item.id, item.name, item.picture, 40)}
						<div class="pt">
							<b>{item.name}</b>
							<small>
								{item.category} · {shortDayLabel(borrowDate).replace(/,.*$/, '')} {parseDay(borrowDate).getDate()}: {freeOn(item, borrowDate)} free{#if nextBookable}{' · '}{shortDayLabel(nextBookable).replace(/,.*$/, '')} {parseDay(nextBookable).getDate()}: {freeOn(item, nextBookable)} free{/if}
							</small>
						</div>
						{#if added}
							<span class="badge t-green ml-auto">Added</span>
						{:else if item.available > 0}
							<button type="button" class="btn sm ml-auto" onclick={(e) => (e.stopPropagation(), addItemToCart(item))}><Plus size={14} />Add</button>
						{:else}
							<span class="badge t-red ml-auto">None available</span>
						{/if}
					</div>
				{:else}
					<p class="empty">{searchQuery || selectedCategoryFilter !== 'all' ? 'No equipment matches. Try another search or category.' : 'No equipment is free on the days you can book.'}</p>
				{/each}
				{#if filteredEquipment.length > PER_PAGE}
					<div class="eqfoot"><ListFoot page={pickPage} total={filteredEquipment.length} per={PER_PAGE} note="" onpage={(n) => (pickPage = n)} /></div>
				{/if}
			{/if}
		</div>
		{#snippet footer()}<button type="button" class="btn primary" onclick={() => (showItemSelector = false)}>Done</button>{/snippet}
	</Dialog>

	<!-- Terms and conditions (preview st_terms) -->
	<Dialog open={showTermsModal} size="wide" title="Terms and conditions" subtitle="Last updated May 2026" onclose={() => (showTermsModal = false)}>
		{#snippet icon()}<FileText size={20} />{/snippet}
		<div class="terms">
			<p><b>Who can borrow.</b> You must be enrolled in a lab class. Your trust score must be 60 or higher, and you must have no missing or damaged equipment waiting to be replaced.</p>
			<p><b>Sending a request.</b> Pick the equipment, your class, the day and the purpose (lab exercise, project, demonstration or other). The purpose and notes together can be up to 300 characters.</p>
			<p><b>Choosing the day and time.</b> Book at least two days ahead: the earliest day is the day after tomorrow. Same-day and next-day requests are not allowed. Pickup and return are between 8:00 AM and 5:00 PM on the same day.</p>
			<p><b>Approval and pickup.</b> Your instructor approves the request, the custodian prepares it, and you pick it up at the lab desk by showing your QR code.</p>
			<p><b>One request at a time.</b> You can have one open request. You can send the next one once it is returned, and you can cancel while it is still under review.</p>
			<p><b>Terms.</b> Equipment is for school use only. You are responsible for it from pickup until the custodian checks it back in. Missing or damaged equipment must be replaced with a matching piece, and you may face disciplinary action.</p>
			<h4>Using CHTM Cooks</h4>
			<p><b>Your account.</b> Keep your sign-in details private. You are responsible for everything done with your account.</p>
			<p><b>Acceptable use.</b> Use the platform only for school purposes and within these terms and the law.</p>
			<p><b>Suspension.</b> Access can be suspended if these terms are broken.</p>
			<p><b>Changes.</b> These terms may change; you will be told about important changes. Using the platform after a change means you accept it.</p>
			<p><b>Questions.</b> Contact support@chtmcooks.edu.ph.</p>
		</div>
		{#snippet footer()}<button type="button" class="btn" onclick={() => (showTermsModal = false)}>Close</button>{/snippet}
	</Dialog>

	<!-- Start over -->
	<Dialog open={showResetDialog} size="sm" tone="amber" title="Start over?" subtitle="Clears your choices and takes you back to step 1." onclose={() => (showResetDialog = false)}>
		{#snippet icon()}<RotateCcw size={20} />{/snippet}
		<p class="pnote" style="margin:0">Required equipment stays in your request with one piece each. Nothing has been sent.</p>
		{#snippet footer()}
			<button type="button" class="btn" onclick={() => (showResetDialog = false)}>Keep my choices</button>
			<button type="button" class="btn primary" onclick={resetForm}>Start over</button>
		{/snippet}
	</Dialog>

	{#if view}
		<!-- QR code (preview st_qr) -->
		<Dialog open={showQrModal} title="Your QR code" subtitle="{view.code} · show it at the lab desk" tone="indigo" onclose={() => (showQrModal = false)}>
			{#snippet icon()}<ScanLine size={20} />{/snippet}
			<div class="qrbox">
				<div class="qr qrxl">{#if qrDataUrl}<img src={qrDataUrl} alt="QR code for {view.code}" />{:else}<span class="skel" style="width:100%;height:100%"></span>{/if}</div>
				<b class="mono">{view.code}</b>
				<p class="s">The custodian scans it when you pick up and when you return. Turn your screen brightness up.</p>
			</div>
			{#snippet footer()}<button type="button" class="btn" onclick={() => (showQrModal = false)}>Close</button>{/snippet}
		</Dialog>

		<!-- Cancel (preview st_cancel) -->
		<Dialog
			open={showCancelDialog}
			size="sm"
			tone="red"
			danger
			title="Cancel {view.code}?"
			subtitle="Your instructor will no longer see it, and you can send a new request right away."
			busy={actionBusy}
			onclose={() => (showCancelDialog = false)}
		>
			{#snippet icon()}<X size={20} />{/snippet}
			<p class="pnote" style="margin:0">This cannot be undone. The equipment in it goes back to the shelf for others.</p>
			{#snippet footer()}
				<button type="button" class="btn" onclick={() => (showCancelDialog = false)} disabled={actionBusy}>Keep it</button>
				<button type="button" class="btn danger" onclick={confirmCancel} disabled={actionBusy}>{actionBusy ? 'Cancelling…' : 'Cancel request'}</button>
			{/snippet}
		</Dialog>

		<!-- Appeal (preview st_appeal) -->
		<Dialog
			open={showAppealDialog}
			title="Appeal this decision"
			subtitle="{view.code} · You can appeal only once, before the borrow date."
			busy={actionBusy}
			onclose={() => (showAppealDialog = false)}
		>
			{#snippet icon()}<ClipboardList size={20} />{/snippet}
			{#if view.record?.rejectReason}
				<div class="callout" style="margin:0">
					<TriangleAlert size={18} />
					<span><b>Why it was declined:</b> "{view.record.rejectReason}"{view.record.instructor?.fullName ? ` · ${view.record.instructor.fullName}` : ''}</span>
				</div>
			{/if}
			<label class="fld full">
				<span>Why should it be approved?</span>
				<textarea rows="4" maxlength={APPEAL_MAX} placeholder="Explain in {APPEAL_MIN} to {APPEAL_MAX} characters" bind:value={appealReason}></textarea>
				<small class={appealReason.trim().length > 0 && appealReason.trim().length < APPEAL_MIN ? 'err' : ''}>{appealReason.trim().length} of {APPEAL_MAX}{appealReason.trim().length < APPEAL_MIN ? ` · at least ${APPEAL_MIN}` : ''}</small>
			</label>
			{#snippet footer()}
				<button type="button" class="btn" onclick={() => (showAppealDialog = false)} disabled={actionBusy}>Cancel</button>
				<button type="button" class="btn primary" onclick={submitAppeal} disabled={actionBusy || appealReason.trim().length < APPEAL_MIN}>{actionBusy ? 'Sending…' : 'Send appeal'}</button>
			{/snippet}
		</Dialog>

		<!-- How to replace it (preview st_replace) -->
		{#if view.owed}
			<Dialog open={showReplaceDialog} tone="red" title={view.owed.title} subtitle={view.owed.sub} onclose={() => (showReplaceDialog = false)}>
				{#snippet icon()}<TriangleAlert size={20} />{/snippet}
				<ol class="rqnext">{#each view.next as line (line)}<li>{line}</li>{/each}</ol>
				<div class="callout" style="margin:0">
					<TriangleAlert size={18} />
					<span>If you think this is a mistake, talk to the custodian at the lab desk{view.owed.due ? ` before ${view.owed.due}` : ''}.</span>
				</div>
				{#snippet footer()}<button type="button" class="btn" onclick={() => (showReplaceDialog = false)}>Close</button>{/snippet}
			</Dialog>
		{/if}
	{/if}

	{#if previewPhoto}
		<div class="ltbox" role="dialog" aria-modal="true" aria-label="Photo of {previewPhoto.alt}">
			<button type="button" class="scrim" aria-label="Close photo" onclick={() => (previewPhoto = null)}></button>
			<figure>
				<img src={sizedItemImage(previewPhoto.src, 520)} alt={previewPhoto.alt} />
				<figcaption>
					<span>{previewPhoto.alt}</span>
					<button type="button" class="btn sm" onclick={() => (previewPhoto = null)}><X size={14} />Close</button>
				</figcaption>
			</figure>
		</div>
	{/if}
</div>
