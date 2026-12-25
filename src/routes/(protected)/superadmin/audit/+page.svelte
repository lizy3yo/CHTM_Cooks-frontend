<!--
  Audit log (preview PAGES.sa_audit in more-preview/a_superadmin.js):
  everything anyone did, newest first. "All activity" groups the trail into
  sign-in sessions so a morning of work reads as one line; a click opens
  every step in order. The other tabs list single actions, and the borrow
  requests with who took the last step. Nothing here can be edited.
-->
<script lang="ts">
	import PersonAvatar from '$lib/components/ui/PersonAvatar.svelte';
	import RecordLink from '$lib/components/details/RecordLink.svelte';
	import '$lib/styles/redesign.css';
	import { onMount } from 'svelte';
	import { downloadCsv } from '$lib/utils/csv';
	import { recallView, rememberView, onViewChange } from '$lib/stores/viewMemory.svelte';
	import { Search, Download, ChevronLeft, ChevronRight, FileText } from 'lucide-svelte';
	import { inventoryActivityLogsAPI, type InventoryActivityLogEntry } from '$lib/api/inventoryActivityLogs';
	import { borrowRequestsAPI, type BorrowRequestRecord } from '$lib/api/borrowRequests';
	import { subscribeToTopics } from '$lib/api/realtime';
	import { authAuditEventsAPI, type AuthAuditEvent } from '$lib/api/authAuditEvents';
	import { requestAuditEventsAPI, type RequestAuditEvent } from '$lib/api/requestAuditEvents';
	import { subscribeToInventoryChanges } from '$lib/api/inventory';
	import { toastStore } from '$lib/stores/toast';
	import { formatDate, formatDateTime } from '$lib/utils/dates';
	import { statusLabel } from '$lib/utils/statusDisplay';
	import { describeUserAgent } from '$lib/utils/userAgent';
	import { shownStatus, statusTone, reqCode, studentName, studentNo } from '$lib/components/requests/requestModel';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import RequestPanel from '$lib/components/requests/RequestPanel.svelte';

	// ─── Tab & filter state ───────────────────────────────────────────────────
	type AuditTab = 'all' | 'user-actions' | 'security' | 'system' | 'requests';
	const saved = recallView<{
		activeTab: AuditTab;
		searchQuery: string;
		selectedAction: string;
		dateFrom: string;
		dateTo: string;
		currentPage: number;
		requestsSearchQuery: string;
		requestsStatusFilter: string;
		requestsCurrentPage: number;
	}>();
	let activeTab = $state<AuditTab>(saved.activeTab ?? 'all');
	let searchQuery = $state(saved.searchQuery ?? '');
	let selectedAction = $state(saved.selectedAction ?? 'all');
	let dateFrom = $state(saved.dateFrom ?? '');
	let dateTo = $state(saved.dateTo ?? '');
	let loading = $state(true);
	let allActivityLoading = $state(true);
	let userActionsLoading = $state(true);
	let securityEventsLoading = $state(true);
	let systemChangesLoading = $state(true);
	let requestsTabLoading = $state(true);
	let inFlightLoadId = 0;

	let logs = $state<InventoryActivityLogEntry[]>([]);
	let requests = $state<BorrowRequestRecord[]>([]);
	let authEvents = $state<AuthAuditEvent[]>([]);
	let requestAuditEvents = $state<RequestAuditEvent[]>([]);

	const activeTabLoading = $derived(
		activeTab === 'all'          ? allActivityLoading :
		activeTab === 'user-actions' ? userActionsLoading :
		activeTab === 'security'     ? securityEventsLoading :
		activeTab === 'system'       ? systemChangesLoading :
		requestsTabLoading
	);

	let requestsSearchQuery = $state(saved.requestsSearchQuery ?? '');
	let requestsStatusFilter = $state(saved.requestsStatusFilter ?? 'all');
	let requestsCurrentPage = $state(saved.requestsCurrentPage ?? 1);

	// ─── Pagination: 10 per page on every tab ─────────────────────────────────
	const PER = 10;
	let currentPage = $state(saved.currentPage ?? 1);

	let _pollInterval: ReturnType<typeof setInterval> | null = null;
	let refreshTimer: ReturnType<typeof setTimeout> | null = null;
	let unsubscribeInventory: (() => void) | null = null;

	// ─── Session grouping types ───────────────────────────────────────────────
	type ActivityEntry =
		| { kind: 'auth';     timestamp: Date; data: AuthAuditEvent }
		| { kind: 'log';     timestamp: Date; data: InventoryActivityLogEntry }
		| { kind: 'request'; timestamp: Date; data: BorrowRequestRecord }
		| { kind: 'request-audit'; timestamp: Date; data: RequestAuditEvent };

	interface AuditSession {
		sessionId:            string;
		userId:               string;
		userName:             string;
		userRole:             string;
		userProfilePhotoUrl?: string;
		loginTime:            Date;
		logoutTime:           Date | null;   // null = still active or logout not yet recorded
		ipAddress?:           string;
		eventCount:           number;
		events:               ActivityEntry[];
	}

	// ─── Lifecycle ────────────────────────────────────────────────────────────
	function scheduleRefresh(): void {
		if (refreshTimer !== null) clearTimeout(refreshTimer);
		refreshTimer = setTimeout(() => {
			refreshTimer = null;
			void loadLogs(false);
		}, 250);
	}

	function hydrateFromCache(): boolean {
		const cached = inventoryActivityLogsAPI.peekCachedLogs({ limit: 200 });
		if (!cached) return false;
		logs = cached.activityLogs;
		loading = false;
		allActivityLoading = false;
		userActionsLoading = false;
		securityEventsLoading = false;
		systemChangesLoading = false;
		return true;
	}

	// First render: fill every source of the default "All activity" view from the
	// cache or the server-rendered seed (the peeks return it on the server and
	// while hydrating), with the same params as loadAllAuditProgressive, so the
	// first HTML already shows the grouped sessions.
	{
		const cachedRequests = borrowRequestsAPI.peekCachedList({ limit: 500, sortBy: 'createdAt' });
		if (cachedRequests) requests = cachedRequests.requests;
		const cachedAuthEvents = authAuditEventsAPI.peekCache({ limit: 500 });
		if (cachedAuthEvents) authEvents = cachedAuthEvents.events;
		const cachedRequestAudit = requestAuditEventsAPI.peekCache({ limit: 1000 });
		if (cachedRequestAudit) requestAuditEvents = cachedRequestAudit.events;
		hydrateFromCache();
	}

	onMount(() => {
		hydrateFromCache();
		loadAllAuditProgressive(logs.length === 0).catch((err) => {
			console.error('Failed progressive load:', err);
		});

		unsubscribeInventory = subscribeToInventoryChanges(() => scheduleRefresh());

		// Request and account activity belong in the trail too.
		const unsubscribeActivity = subscribeToTopics(
			['borrow_request_change', 'user_change'],
			(reason) => {
				if (reason === 'change') scheduleRefresh();
			}
		);

		_pollInterval = setInterval(() => { void loadLogs(false, true); }, 30_000);

		const onFocus   = () => { void loadLogs(false, true); };
		const onVisible = () => { if (document.visibilityState === 'visible') void loadLogs(false, true); };
		window.addEventListener('focus', onFocus);
		document.addEventListener('visibilitychange', onVisible);

		return () => {
			unsubscribeInventory?.();
			unsubscribeActivity();
			if (_pollInterval !== null) clearInterval(_pollInterval);
			if (refreshTimer !== null) clearTimeout(refreshTimer);
			window.removeEventListener('focus', onFocus);
			document.removeEventListener('visibilitychange', onVisible);
		};
	});

	async function loadAllAuditProgressive(forceRefresh = true) {
		const loadId = ++inFlightLoadId;

		const [logsRes, reqsRes, authRes, requestAuditRes] = await Promise.allSettled([
			inventoryActivityLogsAPI.getActivityLogs({ limit: 200, forceRefresh }),
			borrowRequestsAPI.list({ limit: 500, sortBy: 'createdAt' }, { forceRefresh }),
			authAuditEventsAPI.getEvents({ limit: 500, forceRefresh }).catch(() => null),
			requestAuditEventsAPI.getEvents({ limit: 1000, forceRefresh }).catch(() => null)
		]);

		if (loadId !== inFlightLoadId) return;

		if (logsRes.status === 'fulfilled') logs = logsRes.value.activityLogs;
		if (reqsRes.status === 'fulfilled') requests = reqsRes.value.requests;
		if (authRes.status === 'fulfilled' && authRes.value) authEvents = authRes.value.events;
		if (requestAuditRes.status === 'fulfilled' && requestAuditRes.value) requestAuditEvents = requestAuditRes.value.events;
		allActivityLoading = false;

		await new Promise(r => setTimeout(r, 120)); if (loadId !== inFlightLoadId) return;
		userActionsLoading = false;
		await new Promise(r => setTimeout(r, 120)); if (loadId !== inFlightLoadId) return;
		securityEventsLoading = false;
		await new Promise(r => setTimeout(r, 120)); if (loadId !== inFlightLoadId) return;
		systemChangesLoading = false;
		await new Promise(r => setTimeout(r, 120)); if (loadId !== inFlightLoadId) return;
		requestsTabLoading = false;
	}

	async function loadLogs(showLoader = true, _forceRefresh = true) {
		if (showLoader) {
			if (logs.length === 0) {
				allActivityLoading = true;
				userActionsLoading = true;
				securityEventsLoading = true;
				systemChangesLoading = true;
			}
			await loadAllAuditProgressive(_forceRefresh);
		} else {
			try {
				const [res, authRes, requestAuditRes] = await Promise.allSettled([
					inventoryActivityLogsAPI.getActivityLogs({ limit: 200, forceRefresh: true }),
					authAuditEventsAPI.getEvents({ limit: 500, forceRefresh: true }).catch(() => null),
					requestAuditEventsAPI.getEvents({ limit: 1000, forceRefresh: true }).catch(() => null)
				]);
				if (res.status === 'fulfilled') logs = res.value.activityLogs;
				if (authRes.status === 'fulfilled' && authRes.value) authEvents = authRes.value.events;
				if (requestAuditRes.status === 'fulfilled' && requestAuditRes.value) requestAuditEvents = requestAuditRes.value.events;
			} catch (error: any) {
				toastStore.error(error.message || 'Could not load the audit log.');
			}
		}
	}

	// ─── Wording: every record type in plain words ────────────────────────────
	const ROLE_TEXT: Record<string, string> = { superadmin: 'Superadmin', admin: 'Admin', custodian: 'Custodian', instructor: 'Instructor', student: 'Student', system: 'System' };
	const roleText = (r?: string) => (r ? (ROLE_TEXT[r.toLowerCase()] ?? r.charAt(0).toUpperCase() + r.slice(1)) : '—');
	const initials = (n?: string) => (n ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';
	const timeOf = (d: Date | string) => formatDateTime(d).split(' · ')[1] ?? '';

	/** A borrow-request id inside an API path, as a REQ code. */
	function apiResource(path: string): string {
		const m = path.match(/\/api\/borrow-requests\/([a-z\d]+)/i);
		return m ? reqCode(m[1]) : '';
	}

	/** API call → [what happened, badge tone]. */
	function apiAction(method: string, path: string): [string, string] {
		const m = method.toUpperCase();
		if (path.includes('/api/borrow-requests')) {
			if (m === 'POST') {
				if (path.endsWith('/approve')) return ['Approved request', 't-green'];
				if (path.endsWith('/reject')) return ['Declined request', 't-red'];
				if (path.endsWith('/release')) return ['Marked ready for pickup', 't-blue'];
				if (path.endsWith('/pickup')) return ['Confirmed pickup', 't-blue'];
				if (path.endsWith('/return')) return ['Confirmed return', 't-blue'];
				if (path.endsWith('/missing')) return ['Marked missing or damaged', 't-red'];
				if (path.endsWith('/appeal')) return ['Appealed a decline', 't-violet'];
				if (path.endsWith('/inspect-items')) return ['Checked returned equipment', 't-blue'];
				if (path.endsWith('/due-date')) return ['Changed the return date', 't-blue'];
				if (path.endsWith('/send-reminder')) return ['Sent a return reminder', 't-blue'];
				return ['Sent borrow request', 't-blue'];
			}
			if (m === 'DELETE') return ['Cancelled request', 't-red'];
		}
		if (path.includes('/api/auth')) {
			if (path.endsWith('/login')) return ['Signed in', 't-violet'];
			if (path.endsWith('/logout')) return ['Signed out', 't-gray'];
			if (path.endsWith('/register')) return ['Created an account', 't-green'];
		}
		if (path.includes('/api/inventory')) {
			if (m === 'POST') return ['Added equipment', 't-green'];
			if (m === 'PUT' || m === 'PATCH') return ['Updated equipment', 't-blue'];
			if (m === 'DELETE') return ['Deleted equipment', 't-red'];
		}
		if (path.includes('/api/users')) {
			if (m === 'POST') return ['Created user', 't-green'];
			if (m === 'PUT' || m === 'PATCH') return ['Updated user', 't-blue'];
			if (m === 'DELETE') return ['Removed user', 't-red'];
		}
		if (path.includes('/api/class-codes')) {
			if (path.includes('/enrollments')) return ['Changed a class roster', 't-blue'];
			if (m === 'POST') return ['Created class', 't-green'];
			if (m === 'DELETE') return ['Removed class', 't-red'];
			return ['Updated class', 't-blue'];
		}
		if (path.includes('/api/system-data')) {
			if (path.endsWith('/reset')) return ['Reset all activity', 't-red'];
			return m === 'DELETE' ? ['Turned off sample data', 't-amber'] : ['Turned on sample data', 't-blue'];
		}
		return [`${m} ${path.split('/').pop() || path}`, 't-gray'];
	}

	const LOG_NOUN: Record<string, string> = { item: 'equipment', category: 'category', user: 'user', class: 'class', enrollment: 'enrollment' };
	const LOG_VERB: Record<string, string> = { created: 'Added', updated: 'Updated', deleted: 'Deleted', archived: 'Archived', restored: 'Restored' };
	const COUNT_TEXT: Record<string, string> = { reconciled: 'Fixed a count', discrepancy: 'Found a count mismatch', quantity_changed: 'Changed a count' };
	/** Activity-log action → [what happened, badge tone]. */
	function logAction(l: InventoryActivityLogEntry): [string, string] {
		const m = l.action.match(/^(item|category|stock|user|class|enrollment)_(.+)$/);
		const prefix = m?.[1] ?? '';
		const verb = m?.[2] ?? l.action;
		if (COUNT_TEXT[verb]) return [COUNT_TEXT[verb], verb === 'discrepancy' ? 't-amber' : 't-blue'];
		if (/login/i.test(l.action)) return ['Signed in', 't-violet'];
		const noun = LOG_NOUN[prefix] ?? (l.entityType === 'category' ? 'category' : 'equipment');
		const v = verb === 'created' && (prefix === 'user' || prefix === 'class') ? 'Created' : (LOG_VERB[verb] ?? verb.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()));
		const tone = verb === 'created' ? 't-green' : verb === 'deleted' ? 't-red' : verb === 'archived' ? 't-gray' : 't-blue';
		return [`${v} ${noun}`, tone];
	}

	const FIELD_TEXT: Record<string, string> = { quantity: 'Count', eomCount: 'Count', name: 'Name', category: 'Category', condition: 'Condition', description: 'Description', isRequired: 'Required for classes', is_required: 'Required for classes', location: 'Location', picture: 'Picture', status: 'Status', price: 'Price' };
	const fieldText = (f: string) => FIELD_TEXT[f] ?? f.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
	const show = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : v === true ? 'Yes' : v === false ? 'No' : typeof v === 'object' ? JSON.stringify(v) : String(v));
	type Change = { field: string; oldValue: any; newValue: any };
	/** Most entries list field changes; a count fix stores { quantityBefore, quantityAfter } instead. */
	function changesOf(l: InventoryActivityLogEntry): Change[] {
		const raw = l.changes as unknown;
		if (Array.isArray(raw)) return raw;
		if (!raw || typeof raw !== 'object') return [];
		const o = raw as Record<string, any>;
		return 'quantityBefore' in o || 'quantityAfter' in o ? [{ field: 'quantity', oldValue: o.quantityBefore, newValue: o.quantityAfter }] : [];
	}
	const changeText = (c: Change) => (c.field === 'picture' ? 'changed' : c.oldValue === undefined ? show(c.newValue) : `${show(c.oldValue)} → ${show(c.newValue)}`);
	function changeLine(l: InventoryActivityLogEntry): string {
		const c = changesOf(l);
		if (!c.length) return (l.metadata?.notes as string) || '';
		const first = `${fieldText(c[0].field).toLowerCase()} ${changeText(c[0])}`;
		return c.length > 1 ? `${first} · ${c.length - 1} more` : first;
	}

	/** One step of the trail in plain words: what, the record or detail, badge tone. */
	function describe(e: ActivityEntry): { label: string; detail: string; tone: string } {
		switch (e.kind) {
			case 'auth':
				return e.data.action === 'login'
					? { label: 'Signed in', detail: e.data.ipAddress ? `${e.data.email} · from ${e.data.ipAddress}` : e.data.email, tone: 't-violet' }
					: { label: 'Signed out', detail: e.data.email, tone: 't-gray' };
			case 'log': {
				const [label, tone] = logAction(e.data);
				const line = changeLine(e.data);
				return { label, detail: [e.data.entityName || 'Unnamed', line].filter(Boolean).join(' · '), tone };
			}
			case 'request':
				return { label: 'Sent borrow request', detail: `${reqCode(e.data.id)} · ${e.data.items.length} equipment`, tone: 't-blue' };
			case 'request-audit': {
				const [label, tone] = apiAction(e.data.method, e.data.path);
				const failed = e.data.statusCode >= 400;
				const device = describeUserAgent(e.data.userAgent)?.label;
				const detail = [apiResource(e.data.path), failed ? `did not go through (${e.data.statusCode})` : '', device].filter(Boolean).join(' · ');
				return { label, detail: detail || (e.data.ipAddress ? `from ${e.data.ipAddress}` : ''), tone: failed ? 't-red' : tone };
			}
		}
	}

	/** Downloads what the current tab shows (with its search and filters) as CSV. */
	function exportAuditLogs() {
		const stamp = new Date().toLocaleDateString('en-CA');
		const when = (d: Date | string) => formatDateTime(d);
		let header = ['Date and time', 'Person', 'Role', 'What they did', 'Details', 'IP address'];
		let rows: (string | number | null | undefined)[][] = [];

		const entryRow = (e: ActivityEntry, fallbackName = '', fallbackRole = '') => {
			const d = describe(e);
			switch (e.kind) {
				case 'auth':
					return [when(e.timestamp), e.data.userName, roleText(e.data.userRole), d.label, e.data.email, e.data.ipAddress];
				case 'log':
					return [when(e.timestamp), e.data.userName, roleText(e.data.userRole), d.label, d.detail, e.data.ipAddress];
				case 'request':
					return [when(e.timestamp), e.data.student?.fullName ?? fallbackName, 'Student', d.label, e.data.purpose ?? d.detail, ''];
				case 'request-audit':
					return [when(e.timestamp), e.data.userName ?? fallbackName, roleText(e.data.userRole ?? fallbackRole), d.label, `${e.data.method} ${e.data.path} · result ${e.data.statusCode}, ${e.data.responseTimeMs} ms`, e.data.ipAddress];
			}
		};

		if (activeTab === 'all') {
			for (const session of displaySessions) {
				for (const e of session.events) rows.push(entryRow(e, session.userName, session.userRole));
			}
		} else if (activeTab === 'requests') {
			header = ['Created', 'Request', 'Student', 'Email', 'Status', 'Last step by', 'Last step', 'Purpose'];
			rows = filteredRequests.map((r) => {
				const a = getRequestActor(r);
				return [when(r.createdAt), reqCode(r.id), r.student?.fullName, r.student?.email, statusLabel(shownStatus(r)), a.name, a.action, r.purpose];
			});
		} else {
			rows = filteredRows.map((row) => entryRow(row.entry));
		}

		if (rows.length === 0) {
			toastStore.info('Nothing to export with the current filters.', 'Export');
			return;
		}
		downloadCsv(`chtm-audit-${activeTab}-${stamp}.csv`, header, rows);
		toastStore.success(`Downloaded ${rows.length} ${rows.length === 1 ? 'row' : 'rows'}.`, 'Export');
	}

	// ─── Actor resolution for Borrow Requests audit tab ──────────────────────
	/**
	 * Returns the user who performed the most recent lifecycle action on the
	 * request, together with a plain description and timestamp.
	 *
	 * Resolution order (mirrors the workflow):
	 *   approved_instructor | rejected  → instructor
	 *   ready_for_pickup | borrowed | returned | resolved | missing → custodian
	 *   pending_instructor | pending_return | cancelled → student
	 */
	function getRequestActor(req: BorrowRequestRecord) {
		const INSTRUCTOR_STATUSES = ['approved_instructor', 'rejected'];
		const CUSTODIAN_STATUSES  = ['ready_for_pickup', 'borrowed', 'returned', 'resolved', 'missing'];

		if (INSTRUCTOR_STATUSES.includes(req.status) && req.instructor) {
			return {
				name:     req.instructor.fullName ?? '—',
				role:     'instructor',
				action:   req.status === 'approved_instructor' ? 'Approved request' : 'Declined request',
				at:       req.status === 'approved_instructor' ? req.approvedAt : req.rejectedAt
			};
		}

		if (CUSTODIAN_STATUSES.includes(req.status) && req.custodian) {
			const actionLabels: Record<string, string> = {
				ready_for_pickup: 'Marked ready for pickup',
				borrowed:         'Confirmed pickup',
				returned:         'Confirmed return',
				resolved:         'Recorded the replacement',
				missing:          'Marked missing or damaged'
			};
			const actionTimestamps: Record<string, string | undefined> = {
				ready_for_pickup: req.releasedAt,
				borrowed:         req.pickedUpAt,
				returned:         req.returnedAt,
				resolved:         req.resolvedAt,
				missing:          req.missingAt
			};
			return {
				name:     req.custodian.fullName ?? '—',
				role:     'custodian',
				action:   actionLabels[req.status] ?? statusLabel(req.status),
				at:       actionTimestamps[req.status]
			};
		}

		// Default: student-driven statuses (pending_instructor, pending_return, cancelled)
		const studentActionLabels: Record<string, string> = {
			pending_instructor: 'Sent the request',
			pending_return:     'Handed the equipment back',
			cancelled:          'Cancelled the request'
		};
		return {
			name:     req.student?.fullName ?? 'Unknown',
			role:     'student',
			action:   studentActionLabels[req.status] ?? 'Sent the request',
			at:       req.status === 'pending_return' ? undefined : req.createdAt
		};
	}

	// ─── Action filter ───────────────────────────────────────────────────────
	type Group = 'auth' | 'req' | 'equip' | 'people' | 'other';
	/** Which group of the Action filter an entry belongs to. */
	function groupOf(entry: ActivityEntry): Group {
		if (entry.kind === 'auth') return 'auth';
		if (entry.kind === 'request') return 'req';
		if (entry.kind === 'log') {
			const a = entry.data.action.toLowerCase();
			if (a.includes('login')) return 'auth';
			if (/^(user|class|enrollment)_/.test(a)) return 'people';
			return 'equip';
		}
		const p = entry.data.path;
		if (p.includes('/api/auth')) return 'auth';
		if (p.includes('/api/borrow-requests')) return 'req';
		if (p.includes('/api/inventory')) return 'equip';
		if (p.includes('/api/users') || p.includes('/api/class-codes')) return 'people';
		return 'other';
	}

	function matchActivityAction(entry: ActivityEntry, filterValue: string): boolean {
		if (filterValue === 'all') return true;
		if (filterValue.startsWith('g:')) return groupOf(entry) === filterValue.slice(2);

		if (entry.kind === 'auth') {
			return entry.data.action === filterValue;
		}

		if (entry.kind === 'log') {
			const act = entry.data.action.toLowerCase();
			if (filterValue === 'item_created') return act === 'item_created' || act === 'created';
			if (filterValue === 'item_updated') return act === 'item_updated' || act === 'updated' || act === 'quantity_changed';
			if (filterValue === 'item_deleted') return act === 'item_deleted' || act === 'deleted';
			if (filterValue === 'item_archived') return act === 'item_archived' || act === 'archived';
			if (filterValue === 'item_restored') return act === 'item_restored' || act === 'restored';

			if (filterValue === 'category_created') return act === 'category_created' || act === 'category_restored';
			if (filterValue === 'category_updated') return act === 'category_updated';
			if (filterValue === 'category_deleted') return act === 'category_deleted';
			if (filterValue === 'category_restored') return act === 'category_restored';

			if (filterValue === 'user_created') return act === 'user_created';
			if (filterValue === 'user_updated') return act === 'user_updated';
			if (filterValue === 'user_deleted') return act === 'user_deleted';

			if (filterValue === 'class_created') return act === 'class_created';
			if (filterValue === 'class_deleted') return act === 'class_deleted';
			if (filterValue === 'enrollment_updated') return act === 'enrollment_updated';

			return act.includes(filterValue);
		}

		if (entry.kind === 'request') {
			return filterValue === 'submit_request';
		}

		const api = entry.data;
		const method = api.method.toUpperCase();
		const path = api.path;

		if (path.includes('/api/borrow-requests')) {
			if (method === 'POST') {
				if (path.endsWith('/approve')) return filterValue === 'approve_request';
				if (path.endsWith('/reject')) return filterValue === 'reject_request';
				if (path.endsWith('/release')) return filterValue === 'release_pickup';
				if (path.endsWith('/pickup')) return filterValue === 'confirm_pickup';
				if (path.endsWith('/return')) return filterValue === 'confirm_return';
				if (path.endsWith('/missing')) return filterValue === 'mark_missing';
				if (path.endsWith('/appeal')) return filterValue === 'appeal_rejection';
				if (path.endsWith('/inspect-items')) return filterValue === 'inspect_items';
				if (path.endsWith('/due-date')) return filterValue === 'extend_due_date';
				if (path.endsWith('/send-reminder')) return filterValue === 'send_reminder';
				return filterValue === 'submit_request';
			}
			if (method === 'DELETE') return filterValue === 'cancel_request';
		}

		if (path.includes('/api/auth')) {
			if (path.endsWith('/login')) return filterValue === 'login';
			if (path.endsWith('/logout')) return filterValue === 'logout';
			if (path.endsWith('/register')) return filterValue === 'register';
		}

		if (path.includes('/api/inventory')) {
			if (method === 'POST') return filterValue === 'item_created';
			if (method === 'PUT' || method === 'PATCH') return filterValue === 'item_updated';
			if (method === 'DELETE') return filterValue === 'item_deleted';
		}

		if (path.includes('/api/users')) {
			if (method === 'POST') return filterValue === 'user_created';
			if (method === 'PUT' || method === 'PATCH') return filterValue === 'user_updated';
			if (method === 'DELETE') return filterValue === 'user_deleted';
		}

		if (path.includes('/api/class-codes')) {
			if (method === 'POST') return filterValue === 'class_created';
			if (method === 'DELETE') return filterValue === 'class_deleted';
			if (path.includes('/enrollments')) return filterValue === 'enrollment_updated';
		}

		return false;
	}

	// ─── Date filter (From / To, the school's local days) ─────────────────────
	const fromTime = $derived(dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : -Infinity);
	const toTime = $derived(dateTo ? new Date(`${dateTo}T23:59:59.999`).getTime() : Infinity);
	const inRange = (d: Date) => d.getTime() >= fromTime && d.getTime() <= toTime;

	// ─── Single-action tabs (People / Security / System changes) ──────────────
	interface ActionRow {
		id: string;
		entry: ActivityEntry;
		when: Date;
		name: string;
		role: string;
		photo?: string;
		label: string;
		tone: string;
		record: string;
		recordType: string;
		ip?: string;
		email?: string;
		changes: Change[];
		notes?: string;
	}
	function logRow(log: InventoryActivityLogEntry): ActionRow {
		const entry: ActivityEntry = { kind: 'log', timestamp: new Date(log.timestamp), data: log };
		const [label, tone] = logAction(log);
		const prefix = log.action.split('_')[0];
		return {
			id: `log-${log.id}`,
			entry,
			when: entry.timestamp,
			name: log.userName || 'System',
			role: log.userRole || 'system',
			photo: log.userProfilePhotoUrl,
			label,
			tone,
			record: log.entityName || 'Unnamed',
			recordType: prefix === 'user' ? 'User' : prefix === 'class' || prefix === 'enrollment' ? 'Class' : log.entityType === 'category' ? 'Category' : 'Equipment',
			ip: log.ipAddress,
			changes: changesOf(log),
			notes: (log.metadata?.notes as string) || undefined
		};
	}
	function authRow(ev: AuthAuditEvent): ActionRow {
		const entry: ActivityEntry = { kind: 'auth', timestamp: new Date(ev.occurredAt), data: ev };
		const d = describe(entry);
		return {
			id: `auth-${ev.id}`,
			entry,
			when: entry.timestamp,
			name: ev.userName,
			role: ev.userRole,
			photo: ev.userProfilePhotoUrl,
			label: d.label,
			tone: d.tone,
			record: ev.email,
			recordType: 'Account',
			ip: ev.ipAddress ?? undefined,
			email: ev.email,
			changes: []
		};
	}

	const tabRows = $derived.by((): ActionRow[] => {
		if (activeTab === 'all' || activeTab === 'requests') return [];
		const fromLogs = logs
			.filter((log) => {
				const a = log.action.toLowerCase();
				if (activeTab === 'user-actions') return log.userRole !== 'superadmin' && !a.includes('login');
				if (activeTab === 'system') return log.entityType === 'category' || a.includes('update');
				return a.includes('login') || a.includes('auth') || a.includes('delete');
			})
			.map(logRow);
		// Sign-ins and sign-outs are security events too.
		const rows = activeTab === 'security' ? [...fromLogs, ...authEvents.map(authRow)] : fromLogs;
		return rows.sort((a, b) => b.when.getTime() - a.when.getTime());
	});

	const filteredRows = $derived.by(() => {
		const q = searchQuery.toLowerCase();
		return tabRows.filter(
			(r) =>
				inRange(r.when) &&
				matchActivityAction(r.entry, selectedAction) &&
				(!q || [r.name, r.role, r.label, r.record, r.recordType, r.ip, r.email].some((v) => (v ?? '').toLowerCase().includes(q)))
		);
	});

	// ─── Filtered requests (Borrow Requests tab) ──────────────────────────────
	const filteredRequests = $derived(
		requests.filter((r) => {
			const q = requestsSearchQuery.toLowerCase();
			const matchesSearch =
				!q ||
				r.student?.fullName?.toLowerCase().includes(q) ||
				r.student?.email?.toLowerCase().includes(q) ||
				r.id.toLowerCase().includes(q) ||
				reqCode(r.id).toLowerCase().includes(q) ||
				r.purpose?.toLowerCase().includes(q);
			const matchesStatus = requestsStatusFilter === 'all' || shownStatus(r) === requestsStatusFilter || r.status === requestsStatusFilter;
			return matchesSearch && matchesStatus;
		})
	);
	const REQUEST_STATUSES = ['pending_instructor', 'pending_appeal', 'approved_instructor', 'ready_for_pickup', 'borrowed', 'overdue', 'pending_return', 'returned', 'missing', 'resolved', 'rejected', 'cancelled', 'expired'];

	// ─── Session grouping ─────────────────────────────────────────────────────
	// Flat activity feed — all activity types, used for session timelines
	const rawActivityFeed = $derived.by((): ActivityEntry[] => {
		const authEntries: ActivityEntry[] = authEvents
			.map(event => ({ kind: 'auth' as const, timestamp: new Date(event.occurredAt), data: event }));
		const logEntries: ActivityEntry[] = logs
			.map(log => ({ kind: 'log' as const, timestamp: new Date(log.timestamp), data: log }));
		const reqEntries: ActivityEntry[] = requests
			.map(r => ({ kind: 'request' as const, timestamp: new Date(r.createdAt), data: r }));
		const requestAuditEntries: ActivityEntry[] = requestAuditEvents
			.map(event => ({ kind: 'request-audit' as const, timestamp: new Date(event.timestamp), data: event }));
		return [...authEntries, ...logEntries, ...reqEntries, ...requestAuditEntries]
			.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
	});

	const groupedUserActivity = $derived.by((): AuditSession[] => {
		if (rawActivityFeed.length === 0) return [];

		type SessionState = {
			openSession: AuditSession | null;
			sessionCount: number;
		};

		const sessions: AuditSession[] = [];
		const stateByUser = new Map<string, SessionState>();

		function getState(userId: string): SessionState {
			let state = stateByUser.get(userId);
			if (!state) {
				state = { openSession: null, sessionCount: 0 };
				stateByUser.set(userId, state);
			}
			return state;
		}

		function getActorInfo(entry: ActivityEntry) {
			if (entry.kind === 'auth') {
				return {
					userId: entry.data.userId,
					userName: entry.data.userName,
					userRole: entry.data.userRole,
					userProfilePhotoUrl: entry.data.userProfilePhotoUrl,
					ipAddress: entry.data.ipAddress ?? undefined
				};
			}
			if (entry.kind === 'log') {
				return {
					userId: entry.data.userId,
					userName: entry.data.userName || 'System',
					userRole: entry.data.userRole || 'system',
					userProfilePhotoUrl: entry.data.userProfilePhotoUrl,
					ipAddress: entry.data.ipAddress
				};
			}
			if (entry.kind === 'request') {
				return {
					userId: entry.data.studentId,
					userName: entry.data.student?.fullName || 'Unknown',
					userRole: 'student',
					userProfilePhotoUrl: entry.data.student?.profilePhotoUrl,
					ipAddress: undefined
				};
			}
			return {
				userId: entry.data.userId ?? 'system',
				userName: entry.data.userName ?? 'System',
				userRole: entry.data.userRole || 'system',
				userProfilePhotoUrl: entry.data.userProfilePhotoUrl,
				ipAddress: entry.data.ipAddress
			};
		}

		function startSession(entry: ActivityEntry, info: ReturnType<typeof getActorInfo>): AuditSession {
			const state = getState(info.userId);
			state.sessionCount += 1;
			const session: AuditSession = {
				sessionId: `${info.userId}-${entry.timestamp.getTime()}-${state.sessionCount}`,
				userId: info.userId,
				userName: info.userName,
				userRole: info.userRole,
				userProfilePhotoUrl: info.userProfilePhotoUrl,
				loginTime: entry.timestamp,
				logoutTime: entry.timestamp,
				ipAddress: info.ipAddress,
				eventCount: 0,
				events: []
			};
			sessions.push(session);
			state.openSession = session;
			return session;
		}

		function appendToSession(session: AuditSession, entry: ActivityEntry): void {
			session.events.push(entry);
			session.eventCount += 1;
			if (entry.timestamp < session.loginTime) session.loginTime = entry.timestamp;
			if (session.logoutTime && entry.timestamp > session.logoutTime) {
				session.logoutTime = entry.timestamp;
			}
			if (!session.ipAddress) session.ipAddress = getActorInfo(entry).ipAddress;
		}

		for (const entry of rawActivityFeed) {
			const info = getActorInfo(entry);
			const state = getState(info.userId);

			if (entry.kind === 'auth' && entry.data.action === 'login') {
				if (state.openSession) {
					state.openSession.logoutTime = entry.timestamp;
					state.openSession = null;
				}

				const session = startSession(entry, info);
				appendToSession(session, entry);
				continue;
			}

			if (entry.kind === 'auth' && entry.data.action === 'logout') {
				const session = state.openSession ?? startSession(entry, info);
				appendToSession(session, entry);
				session.logoutTime = entry.timestamp;
				state.openSession = null;
				continue;
			}

			const session = state.openSession ?? startSession(entry, info);
			appendToSession(session, entry);
		}

		for (const session of sessions) {
			session.events.sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
		}

		return sessions.sort((a, b) => {
			const timeA = a.logoutTime ? a.logoutTime.getTime() : a.loginTime.getTime();
			const timeB = b.logoutTime ? b.logoutTime.getTime() : b.loginTime.getTime();
			return timeB - timeA;
		});
	});

	const displaySessions = $derived.by(() => {
		const q = searchQuery.toLowerCase();
		const actionFilter = selectedAction;
		const dated = !!(dateFrom || dateTo);

		return groupedUserActivity
			.map((session) => {
				const filteredEvents = session.events.filter((entry) => {
					// 1. Match the action and date filters
					if (!matchActivityAction(entry, actionFilter)) return false;
					if (dated && !inRange(entry.timestamp)) return false;

					// 2. Match the search (on the event itself, or on the session's person)
					if (!q) return true;

					const headerMatch =
						session.userName.toLowerCase().includes(q) ||
						session.userRole.toLowerCase().includes(q) ||
						(session.ipAddress && session.ipAddress.toLowerCase().includes(q));
					if (headerMatch) return true;

					const d = describe(entry);
					if (d.label.toLowerCase().includes(q) || d.detail.toLowerCase().includes(q)) return true;

					if (entry.kind === 'auth') {
						return entry.data.userName.toLowerCase().includes(q) ||
							entry.data.email.toLowerCase().includes(q) ||
							entry.data.action.toLowerCase().includes(q) ||
							entry.data.userRole.toLowerCase().includes(q);
					}
					if (entry.kind === 'log') {
						return entry.data.entityName?.toLowerCase().includes(q) ||
							entry.data.userName?.toLowerCase().includes(q) ||
							entry.data.action?.toLowerCase().includes(q);
					}
					if (entry.kind === 'request') {
						return entry.data.student?.fullName?.toLowerCase().includes(q) ||
							entry.data.student?.email?.toLowerCase().includes(q) ||
							entry.data.id.toLowerCase().includes(q) ||
							entry.data.purpose?.toLowerCase().includes(q);
					}
					return entry.data.method.toLowerCase().includes(q) ||
						entry.data.path.toLowerCase().includes(q) ||
						String(entry.data.statusCode).includes(q);
				});

				return {
					...session,
					events: filteredEvents,
					eventCount: filteredEvents.length
				};
			})
			.filter((session) => {
				// With a search, an action or a date, only sessions with matching steps show
				if (q || actionFilter !== 'all' || dated) {
					return session.eventCount > 0;
				}
				return true;
			});
	});

	/** "8 min", "1h 20m", "3 days", "under a minute". */
	function sessionDuration(session: AuditSession, long = false): string {
		const end = session.logoutTime ?? new Date();
		const ms = end.getTime() - session.loginTime.getTime();
		if (ms < 60_000) return long ? 'under a minute' : '<1 min';
		if (ms < 3_600_000) {
			const m = Math.round(ms / 60_000);
			return long ? `${m} ${m === 1 ? 'minute' : 'minutes'}` : `${m} min`;
		}
		if (ms < 48 * 3_600_000) return `${Math.floor(ms / 3_600_000)}h ${Math.round((ms % 3_600_000) / 60_000)}m`;
		// No sign-out recorded: the steps stretch over days.
		return `${Math.floor(ms / 86_400_000)} days`;
	}
	/** The headline of a session: its first real action (not the sign-in), and how many more. */
	function sessionHeadline(session: AuditSession): string {
		const main = session.events.find((e) => !(e.kind === 'auth' || (e.kind === 'request-audit' && e.data.path.includes('/api/auth')))) ?? session.events[0];
		if (!main) return 'No steps';
		const label = describe(main).label;
		return session.eventCount > 1 ? `${label} and ${session.eventCount - 1} more` : label;
	}

	// ─── Paginated slices ─────────────────────────────────────────────────────
	const listLength = $derived(activeTab === 'all' ? displaySessions.length : activeTab === 'requests' ? filteredRequests.length : filteredRows.length);
	const totalPages = $derived(Math.max(1, Math.ceil(listLength / PER)));
	const pageNow = $derived(activeTab === 'requests' ? requestsCurrentPage : currentPage);
	const paginatedSessions = $derived(displaySessions.slice((currentPage - 1) * PER, currentPage * PER));
	const paginatedRows = $derived(filteredRows.slice((currentPage - 1) * PER, currentPage * PER));
	const paginatedRequests = $derived(filteredRequests.slice((requestsCurrentPage - 1) * PER, requestsCurrentPage * PER));
	const shownCount = $derived(activeTab === 'all' ? paginatedSessions.length : activeTab === 'requests' ? paginatedRequests.length : paginatedRows.length);
	function goPage(p: number) {
		if (activeTab === 'requests') requestsCurrentPage = p;
		else currentPage = p;
	}
	$effect(() => {
		if (!activeTabLoading && pageNow > totalPages) goPage(totalPages);
	});
	function pageList(cur: number, total: number): (number | '…')[] {
		if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
		const out: (number | '…')[] = [1];
		if (cur > 3) out.push('…');
		for (let p = Math.max(2, cur - 1); p <= Math.min(total - 1, cur + 1); p++) out.push(p);
		if (cur < total - 2) out.push('…');
		out.push(total);
		return out;
	}

	// Reset pages on filter/tab change (not on open, so a remembered page survives)
	onViewChange(() => [activeTab, searchQuery, selectedAction, dateFrom, dateTo], () => (currentPage = 1));
	onViewChange(() => [requestsSearchQuery, requestsStatusFilter], () => (requestsCurrentPage = 1));

	rememberView(() => ({
		activeTab,
		searchQuery,
		selectedAction,
		dateFrom,
		dateTo,
		currentPage,
		requestsSearchQuery,
		requestsStatusFilter,
		requestsCurrentPage
	}));

	// ─── Panels ───────────────────────────────────────────────────────────────
	let openSession = $state<AuditSession | null>(null);
	let openRow = $state<ActionRow | null>(null);
	let openReqId = $state<string | null>(null);
	const openReq = $derived(openReqId ? (requests.find((r) => r.id === openReqId) ?? null) : null);

	const TABS: [AuditTab, string][] = [
		['all', 'All activity'],
		['user-actions', 'People'],
		['security', 'Security'],
		['system', 'System changes'],
		['requests', 'Borrow requests']
	];
	const filtersOn = $derived(activeTab === 'requests' ? !!(requestsSearchQuery || requestsStatusFilter !== 'all') : !!(searchQuery || selectedAction !== 'all' || dateFrom || dateTo));
	function clearFilters() {
		if (activeTab === 'requests') {
			requestsSearchQuery = '';
			requestsStatusFilter = 'all';
		} else {
			searchQuery = '';
			selectedAction = 'all';
			dateFrom = '';
			dateTo = '';
		}
	}
</script>

<svelte:head>
	<title>Audit log | CHTM Cooks Superadmin</title>
</svelte:head>

{#snippet person(name: string, role: string, photo?: string)}
	<div class="who">
		<span class="av sm">{#if photo}<img src={photo} alt="" loading="lazy" />{:else}{initials(name)}{/if}</span>
		<div><span class="b">{name}</span><span class="s">{roleText(role)}</span></div>
	</div>
{/snippet}

<div class="rd w-full min-w-0">
	<div class="top">
		<div>
			<h1>Audit log</h1>
			<p class="sub">Everything anyone did in the system, newest first. Nothing here can be edited.</p>
		</div>
		<div class="acts">
			<button type="button" class="btn" title="Download what this tab shows" onclick={exportAuditLogs}><Download size={16} />Export CSV</button>
		</div>
	</div>

	<div class="tabs" role="tablist" aria-label="Audit log tabs">
		{#each TABS as [id, label] (id)}
			<button type="button" role="tab" class={activeTab === id ? 'on' : ''} aria-selected={activeTab === id} onclick={() => (activeTab = id)}>{label}</button>
		{/each}
	</div>

	<div class="tools">
		{#if activeTab === 'requests'}
			<label class="search"><Search size={16} /><input type="search" bind:value={requestsSearchQuery} placeholder="Search by student, email or purpose" aria-label="Search borrow requests" /></label>
			<select bind:value={requestsStatusFilter} aria-label="Status">
				<option value="all">All statuses</option>
				{#each REQUEST_STATUSES as s (s)}<option value={s}>{statusLabel(s)}</option>{/each}
			</select>
		{:else}
			<label class="search"><Search size={16} /><input type="search" bind:value={searchQuery} placeholder="Search by person, action or record" aria-label="Search the audit log" /></label>
			<select bind:value={selectedAction} aria-label="Action">
				<option value="all">All actions</option>
				<optgroup label="Sign-in and sign-out">
					<option value="g:auth">Any sign-in or sign-out</option>
					<option value="login">Signed in</option>
					<option value="logout">Signed out</option>
					<option value="register">Created an account</option>
				</optgroup>
				<optgroup label="Borrow requests">
					<option value="g:req">Any borrow request step</option>
					<option value="submit_request">Sent borrow request</option>
					<option value="approve_request">Approved request</option>
					<option value="reject_request">Declined request</option>
					<option value="cancel_request">Cancelled request</option>
					<option value="release_pickup">Marked ready for pickup</option>
					<option value="confirm_pickup">Confirmed pickup</option>
					<option value="confirm_return">Confirmed return</option>
					<option value="inspect_items">Checked returned equipment</option>
					<option value="extend_due_date">Changed the return date</option>
					<option value="mark_missing">Marked missing or damaged</option>
					<option value="appeal_rejection">Appealed a decline</option>
					<option value="send_reminder">Sent a return reminder</option>
				</optgroup>
				<optgroup label="Equipment and categories">
					<option value="g:equip">Any equipment change</option>
					<option value="item_created">Added equipment</option>
					<option value="item_updated">Updated equipment</option>
					<option value="item_deleted">Deleted equipment</option>
					<option value="item_archived">Archived equipment</option>
					<option value="item_restored">Restored equipment</option>
					<option value="category_created">Added category</option>
					<option value="category_updated">Updated category</option>
					<option value="category_deleted">Deleted category</option>
					<option value="category_restored">Restored category</option>
				</optgroup>
				<optgroup label="Users and classes">
					<option value="g:people">Any user or class change</option>
					<option value="user_created">Created user</option>
					<option value="user_updated">Updated user</option>
					<option value="user_deleted">Removed user</option>
					<option value="class_created">Created class</option>
					<option value="class_deleted">Removed class</option>
					<option value="enrollment_updated">Changed a class roster</option>
				</optgroup>
			</select>
			<input type="date" bind:value={dateFrom} aria-label="From" max={dateTo || undefined} />
			{#if activeTab === 'all'}<input type="date" bind:value={dateTo} aria-label="To" min={dateFrom || undefined} />{/if}
		{/if}
		{#if filtersOn}<button type="button" class="link clear" onclick={clearFilters}>Clear</button>{/if}
		<button type="button" class="btn" title="Download this list as a spreadsheet" onclick={exportAuditLogs}><Download size={16} />Download</button>
	</div>

	{#if activeTabLoading && listLength === 0}
		<div class="tw"><p class="empty">Loading the audit log…</p></div>
	{:else if listLength === 0}
		<div class="tw">
			<p class="empty">
				{#if activeTab === 'requests'}
					{requestsSearchQuery ? `Nothing matches “${requestsSearchQuery}”. Try another name, email or purpose.` : requestsStatusFilter !== 'all' ? 'No requests with that status.' : 'No borrow requests yet.'}
				{:else}
					{searchQuery ? `Nothing matches “${searchQuery}”. Try another person, action or record.` : filtersOn ? 'Nothing matches these filters.' : 'No activity recorded yet.'}
				{/if}
			</p>
		</div>
	{:else}
		<div class="tw">
			<table>
				{#if activeTab === 'all'}
					<colgroup><col style="width:30%" /><col style="width:34%" /><col style="width:22%" /><col style="width:10%" /><col style="width:36px" /></colgroup>
					<thead><tr><th>Person</th><th>What they did</th><th>Session</th><th>Steps</th><th></th></tr></thead>
					<tbody>
						{#each paginatedSessions as session (session.sessionId)}
							<tr class="r {openSession?.sessionId === session.sessionId ? 'sel' : ''}" tabindex="0" onclick={() => (openSession = session)} onkeydown={(e) => e.key === 'Enter' && (openSession = session)}>
								<td data-l="Person">{@render person(session.userName, session.userRole, session.userProfilePhotoUrl)}</td>
								<td data-l="What they did"><span class="b">{sessionHeadline(session)}</span><span class="s">{session.ipAddress ? `from ${session.ipAddress}` : 'address not recorded'}</span></td>
								<td data-l="Session"><span class="b">{formatDate(session.loginTime)}</span><span class="s">{timeOf(session.loginTime)} · {sessionDuration(session)}</span></td>
								<td data-l="Steps">{session.eventCount} {session.eventCount === 1 ? 'step' : 'steps'}</td>
								<td class="chev"><ChevronRight size={16} /></td>
							</tr>
						{/each}
					</tbody>
				{:else if activeTab === 'requests'}
					<colgroup><col style="width:18%" /><col style="width:30%" /><col style="width:30%" /><col style="width:16%" /><col style="width:36px" /></colgroup>
					<thead><tr><th>Request</th><th>Student</th><th>Last step by</th><th>Status</th><th></th></tr></thead>
					<tbody>
						{#each paginatedRequests as req (req.id)}
							{@const actor = getRequestActor(req)}
							{@const st = shownStatus(req)}
							<tr class="r {openReqId === req.id ? 'sel' : ''}" tabindex="0" onclick={() => (openReqId = req.id)} onkeydown={(e) => e.key === 'Enter' && (openReqId = req.id)}>
								<td data-l="Request"><span class="mono">{reqCode(req.id)}</span><span class="s">{req.items.length} equipment · due {formatDate(req.returnDate)}</span></td>
								<td data-l="Student">
									<div class="who">
										<PersonAvatar name={studentName(req)} photoUrl={req.student?.profilePhotoUrl} size={32} personId={req.studentId} />
										<div><span class="b"><RecordLink kind="person" id={req.studentId} label="See {studentName(req)}'s details">{studentName(req)}</RecordLink></span><span class="s">{studentNo(req.student?.email) || '—'}</span></div>
									</div>
								</td>
								<td data-l="Last step by"><span class="b">{actor.name}</span><span class="s">{actor.action}{actor.at ? ` · ${formatDate(actor.at)}` : ''}</span></td>
								<td data-l="Status"><span class="badge {statusTone(st)}">{statusLabel(st)}</span></td>
								<td class="chev"><ChevronRight size={16} /></td>
							</tr>
						{/each}
					</tbody>
				{:else}
					<colgroup><col style="width:18%" /><col style="width:30%" /><col style="width:22%" /><col style="width:26%" /><col style="width:36px" /></colgroup>
					<thead><tr><th>When</th><th>Person</th><th>Action</th><th>Record</th><th></th></tr></thead>
					<tbody>
						{#each paginatedRows as row (row.id)}
							<tr class="r {openRow?.id === row.id ? 'sel' : ''}" tabindex="0" onclick={() => (openRow = row)} onkeydown={(e) => e.key === 'Enter' && (openRow = row)}>
								<td data-l="When"><span class="b">{formatDate(row.when)}</span><span class="s">{timeOf(row.when)}</span></td>
								<td data-l="Person">{@render person(row.name, row.role, row.photo)}</td>
								<td data-l="Action"><span class="badge {row.tone}">{row.label}</span></td>
								<td data-l="Record"><span class="b">{row.record}</span><span class="s">{row.recordType}</span></td>
								<td class="chev"><ChevronRight size={16} /></td>
							</tr>
						{/each}
					</tbody>
				{/if}
			</table>
			<div class="foot">
				<span>Showing {(pageNow - 1) * PER + 1}–{(pageNow - 1) * PER + shownCount} of {listLength} · click a row for the full details</span>
				{#if totalPages > 1}
					<span class="pages">
						<button type="button" disabled={pageNow < 2} aria-label="Previous page" onclick={() => goPage(pageNow - 1)}><ChevronLeft size={14} /></button>
						{#each pageList(pageNow, totalPages) as p, i (i)}
							{#if p === '…'}<span class="gap">…</span>{:else}<button type="button" class={p === pageNow ? 'on' : ''} onclick={() => goPage(p)}>{p}</button>{/if}
						{/each}
						<button type="button" disabled={pageNow >= totalPages} aria-label="Next page" onclick={() => goPage(pageNow + 1)}><ChevronRight size={14} /></button>
					</span>
				{/if}
			</div>
		</div>
	{/if}
</div>

<!-- One session: every step in order -->
<SidePanel open={!!openSession} title={openSession ? `${openSession.userName} · session` : ''} label="Session steps" onclose={() => (openSession = null)}>
	{#snippet media()}
		{#if openSession}<span class="av lg">{#if openSession.userProfilePhotoUrl}<img src={openSession.userProfilePhotoUrl} alt="" />{:else}{initials(openSession.userName)}{/if}</span>{/if}
	{/snippet}
	{#snippet subtitle()}{openSession ? [formatDate(openSession.loginTime), sessionDuration(openSession, true), openSession.ipAddress].filter(Boolean).join(' · ') : ''}{/snippet}
	{#if openSession}
		<section>
			<h4>Every step, in order</h4>
			<ol class="steps">
				{#each openSession.events as e, i (i)}
					{@const d = describe(e)}
					<li class="done"><span class="sd"></span><div><b>{d.label}</b>{#if d.detail}<span>{d.detail}</span>{/if}<small>{timeOf(e.timestamp)}</small></div></li>
				{/each}
			</ol>
		</section>
	{/if}
</SidePanel>

<!-- One action (People, Security, System changes) -->
<SidePanel open={!!openRow} title={openRow?.label ?? ''} label="Action details" onclose={() => (openRow = null)}>
	{#snippet media()}<span class="picon"><FileText size={24} /></span>{/snippet}
	{#snippet subtitle()}{openRow ? `${openRow.name} · ${formatDateTime(openRow.when)}` : ''}{/snippet}
	{#if openRow}
		<section>
			<h4>Details</h4>
			<dl class="pfacts">
				<div><dt>Person</dt><dd>{openRow.name}</dd></div>
				<div><dt>Role</dt><dd>{roleText(openRow.role)}</dd></div>
				<div><dt>IP address</dt><dd>{openRow.ip || 'Not recorded'}</dd></div>
				<div><dt>{openRow.recordType}</dt><dd>{openRow.record}</dd></div>
				{#if openRow.notes}<div><dt>Notes</dt><dd>{openRow.notes}</dd></div>{/if}
			</dl>
		</section>
		{#if openRow.changes.length}
			<section>
				<h4>What changed</h4>
				<dl class="pfacts">
					{#each openRow.changes as c, i (i)}
						<div><dt>{fieldText(c.field)}</dt><dd>{changeText(c)}</dd></div>
					{/each}
				</dl>
			</section>
		{/if}
	{/if}
</SidePanel>

<!-- One borrow request, read only -->
<RequestPanel request={openReq} role="admin" onclose={() => (openReqId = null)} onAction={() => {}} />

<style>
	.tools input[type='date'] {
		flex: 0 1 160px;
	}
	.tools .clear {
		align-self: center;
	}
	@media (max-width: 599px) {
		.tools {
			gap: 8px;
		}
		.tools .search {
			flex: 1 1 100%;
		}
		.tools select,
		.tools input[type='date'] {
			flex: 1 1 calc(50% - 4px);
			min-width: 0;
		}
		.tools > .btn {
			flex: 1 1 100%;
		}
	}
	@media (max-width: 699px) {
		.pages button {
			min-width: 36px;
			height: 36px;
		}
		.tools .clear {
			min-height: 36px;
		}
	}
</style>
