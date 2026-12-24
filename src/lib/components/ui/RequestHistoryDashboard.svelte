<script lang="ts">
	import PersonAvatar from '$lib/components/ui/PersonAvatar.svelte';
	import { onMount } from 'svelte';
	import RecordLink from '$lib/components/details/RecordLink.svelte';
	import { openEquipment } from '$lib/stores/details.svelte';
	import { recallView, rememberView, onViewChange } from '$lib/stores/viewMemory.svelte';
	import { browser } from '$app/environment';
	import { borrowRequestsAPI, type BorrowRequestRecord, type BorrowRequestStatus } from '$lib/api/borrowRequests';
	import { usersAPI, type UserResponse } from '$lib/api/users';
	import { toastStore } from '$lib/stores/toast';
	import { inventoryItemsAPI } from '$lib/api/inventory';
	import ItemImagePlaceholder from '$lib/components/ui/ItemImagePlaceholder.svelte';
	import { Search, ChevronLeft, ChevronRight } from 'lucide-svelte';
	import '$lib/styles/redesign.css';
	import { goto } from '$app/navigation';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import RequestPanel from '$lib/components/requests/RequestPanel.svelte';
	import { sizedItemImage } from '$lib/utils/itemImage';
	import { formatDate, formatDateTime } from '$lib/utils/dates';
	import { shownStatus, statusTone, statusText, reqCode, initials, studentNo, type StaffRole } from '$lib/components/requests/requestModel';

	// Component Props
	let { role = 'admin' } = $props<{ role?: string }>();

	// Hydrate synchronously from the client cache so revisiting the page shows the
	// last-loaded history instantly instead of a skeleton + refetch every time.
	// Mirrors the query used by fetchRequests() so the cache key matches.
	// No `browser` guard: on a full page load the peek returns the server-rendered
	// list, so the server and the hydrating client render the same history.
	const initialHistory = borrowRequestsAPI.peekCachedList({ limit: 1000 });

	// State variables
	let requests = $state<BorrowRequestRecord[]>(initialHistory?.requests ?? []);
	let totalRequestsCount = $state(initialHistory?.total ?? 0);
	let loading = $state(!initialHistory);
	const saved = recallView<{
		activeMainTab: 'requests' | 'items' | 'students' | 'adjustments';
		searchQuery: string;
		statusFilter: string;
		locationFilter: string;
		currentPage: number;
	}>();
	let searchQuery = $state(saved.searchQuery ?? '');
	let statusFilter = $state(saved.statusFilter ?? '');
	let locationFilter = $state(saved.locationFilter ?? '');
	
	// Pagination state
	let currentPage = $state(saved.currentPage ?? 1);
	const itemsPerPage = 10;

	// Detailed student profile modal/drilldown state
	let selectedStudentId = $state<string | null>(null);
	let showStudentDetail = $state(false);

	// Detailed item profile state
	let selectedItemId = $state<string | null>(null);
	let showItemDetail = $state(false);

	// Item adjustments audit state
	export interface ItemAdjustmentRecord {
		id: string;
		itemName: string;
		action: 'add' | 'subtract';
		quantity: number;
		reason: string;
		adjustedBy: string;
		role: string;
		timestamp: string;
	}

	/**
	 * Equipment adjustments: the custodian's own changes to a count, read from
	 * the stock ledger (every change to a count is written there), all time.
	 */
	const ADJUSTMENT_TYPES = ['adjustment', 'edit', 'count_correction', 'reconcile', 'disposal', 'item_created'];
	let adjustments = $state<(ItemAdjustmentRecord & { itemId?: string | null; picture?: string | null; kind: string })[]>([]);
	let adjustmentsLoading = $state(false);
	let adjustmentsLoaded = $state(false);

	async function fetchAdjustments() {
		if (adjustmentsLoaded) return;
		adjustmentsLoading = true;
		try {
			const res = await inventoryItemsAPI.allMovements({ from: '2000-01-01', type: ADJUSTMENT_TYPES.join(','), limit: 2000 });
			adjustments = res.movements
				.filter((m) => m.change !== 0)
				.map((m) => ({
					id: m.id,
					itemName: m.itemName || 'Equipment',
					action: m.change > 0 ? 'add' : 'subtract',
					quantity: Math.abs(m.change),
					reason: m.reason || m.typeLabel,
					adjustedBy: m.userName || 'Staff',
					role: '',
					timestamp: m.createdAt,
					itemId: m.itemId,
					picture: m.picture,
					kind: m.typeLabel
				}));
			adjustmentsLoaded = true;
		} catch (err) {
			console.error('Failed to load equipment adjustments:', err);
		} finally {
			adjustmentsLoading = false;
		}
	}

	// Initialised from the remembered/server-rendered read (same params as fetchStudents).
	let registeredStudents = $state<UserResponse[]>(
		usersAPI.peekCachedUsers({ role: 'student', limit: 1000 })?.users ?? []
	);

	async function fetchStudents() {
		try {
			const res = await usersAPI.getAll({ role: 'student', limit: 1000 });
			registeredStudents = res.users || [];
		} catch (err) {
			console.error('[REQUEST-HISTORY] Failed to load registered students:', err);
		}
	}

	// Fetch all requests, adjustments, and students on mount
	let mountLoadDone = $state(false);
	onMount(async () => {
		try {
			await Promise.all([fetchRequests(), fetchAdjustments(), fetchStudents()]);
		} catch (err: any) {
			console.error('[REQUEST-HISTORY] Failed to load request history:', err);
		} finally {
			loading = false;
			mountLoadDone = true;
		}
	});

	// Live: the history follows requests as they are processed elsewhere.
	onMount(() =>
		borrowRequestsAPI.subscribeToChanges(() => {
			fetchRequests().catch((err) => {
				console.error('[REQUEST-HISTORY] Failed to refresh request history:', err);
			});
		})
	);

	async function fetchRequests() {
		// Fetch with a high limit to compile all-time student history locally.
		// Served from cache while current; a stale copy is brought up to date
		// with only the rows that changed.
		const res = await borrowRequestsAPI.list({ limit: 1000 });
		requests = res.requests;
		totalRequestsCount = res.total;
	}

	// Filtered requests derived state
	const filteredRequests = $derived.by(() => {
		let result = requests;

		if (searchQuery.trim()) {
			const query = searchQuery.toLowerCase().trim();
			result = result.filter(req => {
				const studentName = req.student?.fullName || '';
				const studentEmail = req.student?.email || '';
				const purpose = req.purpose || '';
				const reqId = req.id || '';
				const itemsMatch = req.items.some(item => item.name.toLowerCase().includes(query));

				return (
					studentName.toLowerCase().includes(query) ||
					studentEmail.toLowerCase().includes(query) ||
					purpose.toLowerCase().includes(query) ||
					reqId.toLowerCase().includes(query) ||
					itemsMatch
				);
			});
		}

		if (statusFilter) {
			result = result.filter(req => req.status === statusFilter);
		}

		if (locationFilter) {
			result = result.filter(req => req.usageLocation === locationFilter);
		}

		return result;
	});

	// Group requests by Student to provide student directory and all-time history
	interface StudentStats {
		studentId: string;
		fullName: string;
		email: string;
		profilePhotoUrl?: string;
		yearLevel: string;
		block: string;
		totalRequests: number;
		totalItemsRequested: number;
		statusBreakdown: Record<BorrowRequestStatus, number>;
		requests: BorrowRequestRecord[];
		allItems: Record<string, {
			itemId: string;
			name: string;
			category?: string;
			picture?: string;
			totalQuantity: number;
			lastRequestedAt: string;
		}>;
	}

	const studentDirectory = $derived.by(() => {
		const directory: Record<string, StudentStats> = {};

		// 1. Populate registered students from database first
		for (const u of registeredStudents) {
			const fullName = `${u.firstName} ${u.lastName}`.trim() || 'Student User';
			directory[u.id] = {
				studentId: u.id,
				fullName,
				email: u.email || '',
				profilePhotoUrl: u.profilePhotoUrl,
				yearLevel: u.yearLevel || 'N/A',
				block: u.block || 'N/A',
				totalRequests: 0,
				totalItemsRequested: 0,
				statusBreakdown: {} as any,
				requests: [],
				allItems: {}
			};
		}

		// 2. Aggregate request logs metrics
		for (const req of requests) {
			const sId = req.studentId || (req.student as any)?.id;
			if (!sId) continue;

			if (!directory[sId]) {
				const fullName = req.student?.fullName || 'Student User';
				directory[sId] = {
					studentId: sId,
					fullName,
					email: req.student?.email || '',
					profilePhotoUrl: req.student?.profilePhotoUrl,
					yearLevel: req.student?.yearLevel || 'N/A',
					block: req.student?.block || 'N/A',
					totalRequests: 0,
					totalItemsRequested: 0,
					statusBreakdown: {} as any,
					requests: [],
					allItems: {}
				};
			}

			const stats = directory[sId];
			if (req.student?.fullName) stats.fullName = req.student.fullName;
			if (req.student?.email) stats.email = req.student.email;
			if (req.student?.profilePhotoUrl) stats.profilePhotoUrl = req.student.profilePhotoUrl;
			if (req.student?.yearLevel) stats.yearLevel = req.student.yearLevel;
			if (req.student?.block) stats.block = req.student.block;

			stats.totalRequests += 1;
			stats.requests.push(req);
			stats.statusBreakdown[req.status] = (stats.statusBreakdown[req.status] || 0) + 1;

			for (const item of req.items) {
				stats.totalItemsRequested += item.quantity;
				const itemId = item.itemId;
				if (!stats.allItems[itemId]) {
					stats.allItems[itemId] = {
						itemId: item.itemId,
						name: item.name,
						category: item.category,
						picture: item.picture,
						totalQuantity: 0,
						lastRequestedAt: req.createdAt
					};
				}
				const itemStats = stats.allItems[itemId];
				itemStats.totalQuantity += item.quantity;

				if (new Date(req.createdAt) > new Date(itemStats.lastRequestedAt)) {
					itemStats.lastRequestedAt = req.createdAt;
				}
			}
		}

		return Object.values(directory).sort((a, b) => b.totalRequests - a.totalRequests);
	});

	// Group requests by Item to provide unique requested items directory and who requested them
	interface RequestedItemStats {
		itemId: string;
		name: string;
		category?: string;
		picture?: string;
		totalQuantityRequested: number;
		totalRequestsCount: number;
		lastRequestedAt: string;
		students: Record<string, {
			studentId: string;
			fullName: string;
			email: string;
			profilePhotoUrl?: string;
			yearLevel: string;
			block: string;
			requests: Array<{
				requestId: string;
				quantity: number;
				borrowDate: string;
				returnDate: string;
				status: BorrowRequestStatus;
				purpose: string;
				createdAt: string;
			}>;
		}>;
	}

	const itemsDirectory = $derived.by(() => {
		const directory: Record<string, RequestedItemStats> = {};

		for (const req of requests) {
			for (const item of req.items) {
				const itemId = item.itemId;
				if (!itemId) continue;

				if (!directory[itemId]) {
					directory[itemId] = {
						itemId: itemId,
						name: item.name,
						category: item.category,
						picture: item.picture,
						totalQuantityRequested: 0,
						totalRequestsCount: 0,
						lastRequestedAt: req.createdAt,
						students: {}
					};
				}

				const stats = directory[itemId];
				stats.totalQuantityRequested += item.quantity;
				stats.totalRequestsCount += 1;

				if (new Date(req.createdAt) > new Date(stats.lastRequestedAt)) {
					stats.lastRequestedAt = req.createdAt;
				}

				const studentId = req.studentId;
				if (studentId && req.student) {
					if (!stats.students[studentId]) {
						stats.students[studentId] = {
							studentId: studentId,
							fullName: req.student.fullName || 'Unknown Student',
							email: req.student.email || 'N/A',
							profilePhotoUrl: req.student.profilePhotoUrl,
							yearLevel: req.student.yearLevel || 'N/A',
							block: req.student.block || 'N/A',
							requests: []
						};
					}

					stats.students[studentId].requests.push({
						requestId: req.id,
						quantity: item.quantity,
						borrowDate: req.borrowDate,
						returnDate: req.returnDate,
						status: req.status,
						purpose: req.purpose,
						createdAt: req.createdAt
					});
				}
			}
		}

		return Object.values(directory).sort((a, b) => b.totalQuantityRequested - a.totalQuantityRequested);
	});

	// Get active selected student detailed info
	const selectedStudent = $derived(
		selectedStudentId ? studentDirectory.find(s => s.studentId === selectedStudentId) : null
	);

	const studentAllItemsList = $derived(
		selectedStudent ? Object.values(selectedStudent.allItems).sort((a, b) => b.totalQuantity - a.totalQuantity) : []
	);

	// Get active selected item detailed info
	const selectedItem = $derived(
		selectedItemId ? itemsDirectory.find(i => i.itemId === selectedItemId) : null
	);

	const selectedItemStudentsList = $derived(
		selectedItem ? Object.values(selectedItem.students).sort((a, b) => b.fullName.localeCompare(a.fullName)) : []
	);

	// Filtered requested items derived state
	const filteredRequestedItems = $derived.by(() => {
		let result = itemsDirectory;
		if (searchQuery.trim()) {
			const query = searchQuery.toLowerCase().trim();
			result = result.filter(item => 
				item.name.toLowerCase().includes(query) ||
				(item.category && item.category.toLowerCase().includes(query))
			);
		}
		return result;
	});

	// Filtered students derived state
	const filteredStudents = $derived.by(() => {
		let result = studentDirectory;
		if (searchQuery.trim()) {
			const query = searchQuery.toLowerCase().trim();
			result = result.filter(
				(s) =>
					s.fullName.toLowerCase().includes(query) ||
					s.email.toLowerCase().includes(query) ||
					s.studentId.toLowerCase().includes(query) ||
					s.yearLevel.toLowerCase().includes(query) ||
					s.block.toLowerCase().includes(query)
			);
		}
		return result;
	});

	// Filtered adjustments derived state
	const filteredAdjustments = $derived.by(() => {
		let result = adjustments;
		if (searchQuery.trim()) {
			const query = searchQuery.toLowerCase().trim();
			result = result.filter(
				(a) =>
					a.itemName.toLowerCase().includes(query) ||
					a.reason.toLowerCase().includes(query) ||
					a.adjustedBy.toLowerCase().includes(query) ||
					a.id.toLowerCase().includes(query)
			);
		}
		return result;
	});

	// Pagination math adapt to active tab
	const totalItems = $derived.by(() => {
		if (activeMainTab === 'requests') return filteredRequests.length;
		if (activeMainTab === 'items') return filteredRequestedItems.length;
		if (activeMainTab === 'adjustments') return filteredAdjustments.length;
		return filteredStudents.length;
	});

	const totalPages = $derived(Math.max(1, Math.ceil(totalItems / itemsPerPage)));

	const paginatedRequests = $derived(
		filteredRequests.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)
	);

	const paginatedItems = $derived(
		filteredRequestedItems.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)
	);

	const paginatedStudents = $derived(
		filteredStudents.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)
	);

	const paginatedAdjustments = $derived(
		filteredAdjustments.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)
	);

	// Back to page 1 whenever the search or filters change (not on open, so a
	// remembered page survives).
	onViewChange(() => [searchQuery, statusFilter, locationFilter], () => (currentPage = 1));

	// Keep the page in range if the data shrinks after a refresh; not before every
	// tab's data has loaded (a partial list would undo a remembered page).
	$effect(() => {
		if (!mountLoadDone) return;
		if (currentPage > totalPages) currentPage = totalPages;
	});

	// Tabs for main view
	type MainTab = 'requests' | 'items' | 'students' | 'adjustments';
	let activeMainTab = $state<MainTab>(saved.activeMainTab ?? 'requests');

	rememberView(() => ({ activeMainTab, searchQuery, statusFilter, locationFilter, currentPage }));

	// Tab inside student detailed view
	type DetailTab = 'items' | 'requests';
	let activeDetailTab = $state<DetailTab>('items');

	// Helper for status formatting
	function getStatusBadge(status: BorrowRequestStatus) {
		const config: Record<BorrowRequestStatus, { text: string; class: string }> = {
			pending_instructor: { text: 'Under Review', class: 'bg-yellow-50 text-yellow-800 border-yellow-200' },
			approved_instructor: { text: 'Approved by Instructor', class: 'bg-blue-50 text-blue-800 border-blue-200' },
			ready_for_pickup: { text: 'Ready for Pickup', class: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
			borrowed: { text: 'Borrowed', class: 'bg-purple-50 text-purple-800 border-purple-200' },
			pending_return: { text: 'Return Pending Check', class: 'bg-orange-50 text-orange-800 border-orange-200' },
			missing: { text: 'Missing', class: 'bg-red-50 text-red-800 border-red-200' },
			resolved: { text: 'Resolved', class: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
			returned: { text: 'Returned & Completed', class: 'bg-green-50 text-green-800 border-green-200' },
			cancelled: { text: 'Cancelled', class: 'bg-gray-50 text-gray-800 border-gray-200' },
			rejected: { text: 'Rejected', class: 'bg-rose-50 text-rose-800 border-rose-200' },
			pending_appeal: { text: 'Pending Appeal', class: 'bg-cyan-50 text-cyan-800 border-cyan-200' },
			expired: { text: 'Not Picked Up', class: 'bg-gray-100 text-gray-700 border-gray-300' }
		};

		const c = config[status] || { text: status, class: 'bg-gray-50 text-gray-800 border-gray-200' };
		return `<span class="inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold ${c.class}">${c.text}</span>`;
	}

	function formatTimestamp(dateStr: string): string {
		if (!dateStr) return 'N/A';
		const d = new Date(dateStr);
		return new Intl.DateTimeFormat('en-US', {
			dateStyle: 'medium',
			timeStyle: 'short'
		}).format(d);
	}

	function formatShortDate(dateStr: string): string {
		if (!dateStr) return 'N/A';
		const d = new Date(dateStr);
		return new Intl.DateTimeFormat('en-US', {
			dateStyle: 'medium'
		}).format(d);
	}

	function viewStudentProfile(studentId: string) {
		selectedStudentId = studentId;
		activeDetailTab = 'items';
		showStudentDetail = true;
		
		// Clear item detail states
		selectedItemId = null;
		showItemDetail = false;
	}

	function viewItemDetail(itemId: string) {
		selectedItemId = itemId;
		showItemDetail = true;
		
		// Clear student detail states
		selectedStudentId = null;
		showStudentDetail = false;
	}

	function goBackToList() {
		showStudentDetail = false;
		selectedStudentId = null;
		showItemDetail = false;
		selectedItemId = null;
	}

	// ── Redesign screen helpers ──────────────────────────────────────────────
	const thisYear = new Date().getFullYear();
	const short = (d?: string | null) => (d ? formatDate(d).replace(`, ${thisYear}`, '') : '—');
	const pageButtons = $derived.by(() => {
		const n = totalPages, cur = currentPage, out: number[] = [];
		for (let p = 1; p <= n; p++) {
			if (n > 7 && p > 2 && p < n - 1 && Math.abs(p - cur) > 1) {
				if (p === 3 || p === n - 2) out.push(0);
				continue;
			}
			out.push(p);
		}
		return out;
	});
	const shownCount = $derived(
		activeMainTab === 'requests' ? paginatedRequests.length : activeMainTab === 'items' ? paginatedItems.length : activeMainTab === 'students' ? paginatedStudents.length : paginatedAdjustments.length
	);
	function switchMainTab(t: MainTab) {
		activeMainTab = t;
		currentPage = 1;
		goBackToList();
	}
	/** The request whose details are open (Request logs and the student panel). */
	let openRequestId = $state<string | null>(null);
	const openRequest = $derived(openRequestId ? (requests.find((r) => r.id === openRequestId) ?? null) : null);
	const yearBlock = (y?: string, b?: string) => [y && y !== 'N/A' ? y : '', b && b !== 'N/A' ? `Block ${b}` : ''].filter(Boolean).join(' · ') || '—';
	const PLACES: Record<string, string> = { school: 'In-school', outdoor: 'Outside the school' };
	const STATUS_CHOICES: [string, string][] = [
		['', 'All statuses'],
		['returned', 'Returned'],
		['borrowed', 'Borrowed'],
		['pending_return', 'Return Pending Check'],
		['pending_instructor', 'Under Review'],
		['approved_instructor', 'Being Prepared'],
		['ready_for_pickup', 'Ready for Pickup'],
		['missing', 'Missing'],
		['resolved', 'Resolved'],
		['rejected', 'Declined'],
		['cancelled', 'Cancelled'],
		['expired', 'Expired']
	];
	let openAdjustment = $state<(typeof adjustments)[number] | null>(null);
</script>

<svelte:head>
	<title>History - CHTM Cooks</title>
</svelte:head>

{#snippet eqPhoto(pic: string | undefined, size = 40, id: string | null = null)}
	{#if id}
		<button type="button" class="eph" style="--s:{size}px;cursor:pointer" aria-label="See the equipment details" onclick={(e) => { e.stopPropagation(); openEquipment(id); }}>{#if pic}<img src={sizedItemImage(pic, size * 2)} alt="" loading="lazy" />{:else}<ItemImagePlaceholder size="sm" />{/if}</button>
	{:else}
		<span class="eph" style="--s:{size}px">{#if pic}<img src={sizedItemImage(pic, size * 2)} alt="" loading="lazy" />{:else}<ItemImagePlaceholder size="sm" />{/if}</span>
	{/if}
{/snippet}

{#snippet pager()}
	<div class="foot">
		<span>Showing {totalItems ? (currentPage - 1) * itemsPerPage + 1 : 0}–{(currentPage - 1) * itemsPerPage + shownCount} of {totalItems} · click a row for the full details</span>
		{#if totalPages > 1}
			<span class="pages">
				<button type="button" disabled={currentPage < 2} aria-label="Previous page" onclick={() => (currentPage -= 1)}><ChevronLeft size={14} /></button>
				{#each pageButtons as p, k (k)}
					{#if p === 0}<span class="gap">…</span>{:else}<button type="button" class={p === currentPage ? 'on' : ''} onclick={() => (currentPage = p)}>{p}</button>{/if}
				{/each}
				<button type="button" disabled={currentPage >= totalPages} aria-label="Next page" onclick={() => (currentPage += 1)}><ChevronRight size={14} /></button>
			</span>
		{/if}
	</div>
{/snippet}

<div class="rd w-full min-w-0">
	<div class="top">
		<div>
			<h1 data-tour="{role}-history-header">History</h1>
			<p class="sub">Every past request, equipment and student, all time.</p>
		</div>
	</div>

	<div class="tabs" role="tablist" aria-label="History tabs">
		<button type="button" role="tab" class={activeMainTab === 'requests' ? 'on' : ''} aria-selected={activeMainTab === 'requests'} onclick={() => switchMainTab('requests')}>Request logs<span class="n">{requests.length}</span></button>
		<button type="button" role="tab" class={activeMainTab === 'items' ? 'on' : ''} aria-selected={activeMainTab === 'items'} onclick={() => switchMainTab('items')}>Requested equipment<span class="n">{itemsDirectory.length}</span></button>
		<button type="button" role="tab" class={activeMainTab === 'students' ? 'on' : ''} aria-selected={activeMainTab === 'students'} onclick={() => switchMainTab('students')}>Students<span class="n">{studentDirectory.length}</span></button>
		<button type="button" role="tab" class={activeMainTab === 'adjustments' ? 'on' : ''} aria-selected={activeMainTab === 'adjustments'} onclick={() => switchMainTab('adjustments')}>Equipment adjustments<span class="n">{adjustments.length}</span></button>
	</div>

	<div class="tools">
		<label class="search" data-tour="{role}-history-search">
			<Search size={16} />
			<input
				type="search"
				bind:value={searchQuery}
				aria-label="Search"
				placeholder={activeMainTab === 'requests' ? 'Search by equipment, student or purpose' : activeMainTab === 'items' ? 'Search requested equipment by name or category' : activeMainTab === 'students' ? 'Search students by name or email' : 'Search by equipment, reason or person'}
			/>
		</label>
		{#if activeMainTab === 'requests'}
			<select aria-label="Status" bind:value={statusFilter}>
				{#each STATUS_CHOICES as [v, l] (v)}<option value={v}>{l}</option>{/each}
			</select>
			<select aria-label="Place" bind:value={locationFilter}>
				<option value="">All locations</option>
				<option value="school">In-school</option>
				<option value="outdoor">Outside the school</option>
			</select>
		{/if}
	</div>

	{#if loading && !requests.length}
		<div class="tw"><p class="empty">Loading the history…</p></div>
	{:else if activeMainTab === 'requests'}
		{#if !filteredRequests.length}
			<div class="tw"><p class="empty">{searchQuery ? `Nothing matches “${searchQuery}”. Try another name, number or equipment.` : 'No requests yet.'}</p></div>
		{:else}
			<div class="tw">
				<table>
					<colgroup><col style="width:18%" /><col style="width:38%" /><col style="width:24%" /><col style="width:18%" /><col style="width:36px" /></colgroup>
					<thead><tr><th>Request</th><th>Student</th><th>Borrow dates</th><th>Status</th><th></th></tr></thead>
					<tbody>
						{#each paginatedRequests as r (r.id)}
							{@const st = shownStatus(r)}
							{@const n = r.student?.fullName || 'Student'}
							<tr class="r {st === 'overdue' ? 'tone-red' : ''}" tabindex="0" onclick={() => (openRequestId = r.id)} onkeydown={(e) => e.key === 'Enter' && (openRequestId = r.id)}>
								<td data-l="Request"><span class="mono">{reqCode(r.id)}</span><span class="s">{short(r.createdAt)}</span></td>
								<td data-l="Student"><div class="who"><PersonAvatar name={n} photoUrl={r.student?.profilePhotoUrl} size={32} personId={r.studentId} /><div><span class="b"><RecordLink kind="person" id={r.studentId} label="Open {n}">{n}</RecordLink></span><span class="s">{r.student?.email ?? ''}</span></div></div></td>
								<td data-l="Borrow dates">{short(r.borrowDate)}<span class="s">to {short(r.returnDate)}{r.usageLocation ? ` · ${PLACES[r.usageLocation] ?? ''}` : ''}</span></td>
								<td data-l="Status"><span class="badge {statusTone(st)}">{statusText(st)}</span></td>
								<td class="chev"><ChevronRight size={16} /></td>
							</tr>
						{/each}
					</tbody>
				</table>
				{@render pager()}
			</div>
		{/if}
	{:else if activeMainTab === 'items'}
		{#if !filteredRequestedItems.length}
			<div class="tw"><p class="empty">{searchQuery ? `Nothing matches “${searchQuery}”.` : 'No equipment has been requested yet.'}</p></div>
		{:else}
			<div class="tw">
				<table>
					<colgroup><col style="width:40%" /><col style="width:20%" /><col style="width:18%" /><col style="width:18%" /><col style="width:36px" /></colgroup>
					<thead><tr><th>Equipment</th><th>Times requested</th><th>Pieces</th><th>Borrowers</th><th></th></tr></thead>
					<tbody>
						{#each paginatedItems as it (it.itemId)}
							<tr class="r" tabindex="0" onclick={() => viewItemDetail(it.itemId)} onkeydown={(e) => e.key === 'Enter' && viewItemDetail(it.itemId)}>
								<td data-l="Equipment"><div class="who">{@render eqPhoto(it.picture)}<div><span class="b">{it.name}</span><span class="s">{it.category && it.category !== 'All Items' ? it.category : 'Equipment'}</span></div></div></td>
								<td data-l="Times requested">{it.totalRequestsCount}</td>
								<td data-l="Pieces">{it.totalQuantityRequested}</td>
								<td data-l="Borrowers">{Object.keys(it.students).length}</td>
								<td class="chev"><ChevronRight size={16} /></td>
							</tr>
						{/each}
					</tbody>
				</table>
				{@render pager()}
			</div>
		{/if}
	{:else if activeMainTab === 'students'}
		{#if !filteredStudents.length}
			<div class="tw"><p class="empty">{searchQuery ? `Nothing matches “${searchQuery}”.` : 'No students yet.'}</p></div>
		{:else}
			<div class="tw">
				<table>
					<colgroup><col style="width:40%" /><col style="width:22%" /><col style="width:16%" /><col style="width:16%" /><col style="width:36px" /></colgroup>
					<thead><tr><th>Student</th><th>Year and block</th><th>Requests</th><th>Equipment</th><th></th></tr></thead>
					<tbody>
						{#each paginatedStudents as st (st.studentId)}
							<tr class="r" tabindex="0" onclick={() => viewStudentProfile(st.studentId)} onkeydown={(e) => e.key === 'Enter' && viewStudentProfile(st.studentId)}>
								<td data-l="Student"><div class="who"><span class="av sm">{#if st.profilePhotoUrl}<img src={st.profilePhotoUrl} alt="" />{:else}{initials(st.fullName)}{/if}</span><div><span class="b">{st.fullName}</span><span class="s">{st.email}</span></div></div></td>
								<td data-l="Year and block">{yearBlock(st.yearLevel, st.block)}</td>
								<td data-l="Requests">{st.totalRequests}</td>
								<td data-l="Equipment">{st.totalItemsRequested}</td>
								<td class="chev"><ChevronRight size={16} /></td>
							</tr>
						{/each}
					</tbody>
				</table>
				{@render pager()}
			</div>
		{/if}
	{:else}
		{#if adjustmentsLoading && !adjustments.length}
			<div class="tw"><p class="empty">Loading the adjustments…</p></div>
		{:else if !filteredAdjustments.length}
			<div class="tw"><p class="empty">{searchQuery ? `Nothing matches “${searchQuery}”.` : 'No equipment adjustments yet.'}</p></div>
		{:else}
			<div class="tw">
				<table>
					<colgroup><col style="width:40%" /><col style="width:16%" /><col style="width:26%" /><col style="width:16%" /><col style="width:36px" /></colgroup>
					<thead><tr><th>Equipment</th><th>Change</th><th>When</th><th>By</th><th></th></tr></thead>
					<tbody>
						{#each paginatedAdjustments as a (a.id)}
							<tr class="r" tabindex="0" onclick={() => (openAdjustment = a)} onkeydown={(e) => e.key === 'Enter' && (openAdjustment = a)}>
								<td data-l="Equipment"><div class="who">{@render eqPhoto(a.picture ?? undefined, 40, a.itemId)}<div><span class="b">{a.itemName}</span><span class="s">{a.kind}</span></div></div></td>
								<td data-l="Change"><span class="b {a.action === 'add' ? 'c-green' : 'c-red'}">{a.action === 'add' ? '+' : '−'}{a.quantity}</span></td>
								<td data-l="When">{formatDateTime(a.timestamp)}</td>
								<td data-l="By">{a.adjustedBy}</td>
								<td class="chev"><ChevronRight size={16} /></td>
							</tr>
						{/each}
					</tbody>
				</table>
				{@render pager()}
			</div>
		{/if}
	{/if}

	<!-- Equipment: all-time requests -->
	<SidePanel open={!!selectedItem && showItemDetail} title={selectedItem?.name ?? ''} tone="pink" onclose={goBackToList}>
		{#snippet media()}{#if selectedItem}<span class="eph lg" style="--s:52px">{#if selectedItem.picture}<img src={sizedItemImage(selectedItem.picture, 160)} alt="" />{:else}<ItemImagePlaceholder size="md" />{/if}</span>{/if}{/snippet}
		{#snippet subtitle()}All-time requests{/snippet}
		{#if selectedItem}
			<section>
				<h4>All time</h4>
				<dl class="pfacts">
					<div><dt>Pieces requested</dt><dd>{selectedItem.totalQuantityRequested}</dd></div>
					<div><dt>Times requested</dt><dd>{selectedItem.totalRequestsCount}</dd></div>
					<div><dt>Different borrowers</dt><dd>{selectedItemStudentsList.length}</dd></div>
					<div><dt>Last requested</dt><dd>{short(selectedItem.lastRequestedAt)}</dd></div>
				</dl>
			</section>
			<section>
				<h4>Students who requested it · {selectedItemStudentsList.length}</h4>
				<ul class="plines">
					{#each selectedItemStudentsList as s (s.studentId)}
						{@const last = [...s.requests].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0]}
						<li>
							<button type="button" class="pchip" onclick={() => viewStudentProfile(s.studentId)}><PersonAvatar name={s.fullName} photoUrl={studentDirectory.find((d) => d.studentId === s.studentId)?.profilePhotoUrl} size={22} /><span class="pct"><b>{s.fullName}</b><small>{studentNo(s.email)} · {s.requests.reduce((a, r) => a + r.quantity, 0)} pieces</small></span></button>
							<span class="s" style="margin:0">{short(last?.createdAt)}</span>
						</li>
					{/each}
				</ul>
			</section>
		{/if}
		{#snippet footer()}<button type="button" class="btn" onclick={goBackToList}>Close</button>{/snippet}
	</SidePanel>

	<!-- Student: all-time profile -->
	<SidePanel open={!!selectedStudent && showStudentDetail} title={selectedStudent?.fullName ?? ''} tone="pink" onclose={goBackToList}>
		{#snippet media()}{#if selectedStudent}<span class="av lg">{#if selectedStudent.profilePhotoUrl}<img src={selectedStudent.profilePhotoUrl} alt="" />{:else}{initials(selectedStudent.fullName)}{/if}</span>{/if}{/snippet}
		{#snippet subtitle()}{selectedStudent?.email ?? ''}{/snippet}
		{#if selectedStudent}
			{@const sb = selectedStudent.statusBreakdown}
			<section>
				<h4>All time</h4>
				<dl class="pfacts">
					<div><dt>Total requests</dt><dd>{selectedStudent.totalRequests}</dd></div>
					<div><dt>Pieces requested</dt><dd>{selectedStudent.totalItemsRequested}</dd></div>
					<div><dt>Returned</dt><dd>{(sb.returned ?? 0) + (sb.resolved ?? 0)}</dd></div>
					<div><dt>Missing or damaged</dt><dd class={sb.missing ? 'c-red' : ''}>{sb.missing ?? 0}</dd></div>
					<div><dt>Expired</dt><dd>{sb.expired ?? 0}</dd></div>
					<div><dt>Year and block</dt><dd>{yearBlock(selectedStudent.yearLevel, selectedStudent.block)}</dd></div>
				</dl>
			</section>
			<section>
				<h4>Recent requests</h4>
				{#if selectedStudent.requests.length}
					<ul class="plines">
						{#each [...selectedStudent.requests].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 8) as r (r.id)}
							<li>
								<button type="button" class="link mono" onclick={() => (openRequestId = r.id)}>{reqCode(r.id)}</button>
								<span class="s" style="margin:0 auto 0 10px">{short(r.createdAt)} · {r.items.reduce((a, i) => a + i.quantity, 0)} pieces</span>
								<span class="badge {statusTone(shownStatus(r))}">{statusText(shownStatus(r))}</span>
							</li>
						{/each}
					</ul>
				{:else}
					<p class="pnote">No requests yet.</p>
				{/if}
			</section>
			<section>
				<h4>Equipment requested · {studentAllItemsList.length}</h4>
				<ul class="plines">
					{#each studentAllItemsList.slice(0, 10) as it (it.itemId)}
						<li><button type="button" class="eqi eqlink" style="flex:1;min-width:0;border-radius:8px" onclick={() => openEquipment(it.itemId)}>{@render eqPhoto(it.picture, 32)}<span class="eqt"><span class="eqn">{it.name}</span><small>Last {short(it.lastRequestedAt)}</small></span></button><b>×{it.totalQuantity}</b></li>
					{/each}
				</ul>
			</section>
		{/if}
		{#snippet footer()}<button type="button" class="btn" onclick={goBackToList}>Close</button>{/snippet}
	</SidePanel>

	<!-- One adjustment -->
	<SidePanel open={!!openAdjustment} title={openAdjustment?.itemName ?? ''} tone={openAdjustment?.action === 'add' ? 'green' : 'red'} onclose={() => (openAdjustment = null)}>
		{#snippet media()}{@render eqPhoto(openAdjustment?.picture ?? undefined, 52)}{/snippet}
		{#snippet subtitle()}{openAdjustment ? formatDateTime(openAdjustment.timestamp) : ''}{/snippet}
		{#if openAdjustment}
			<section>
				<h4>Change</h4>
				<dl class="pfacts">
					<div><dt>Type</dt><dd>{openAdjustment.kind}</dd></div>
					<div><dt>Change</dt><dd class={openAdjustment.action === 'add' ? 'c-green' : 'c-red'}>{openAdjustment.action === 'add' ? '+' : '−'}{openAdjustment.quantity}</dd></div>
					<div><dt>Adjusted by</dt><dd><span class="pchip"><span class="av xs">{initials(openAdjustment.adjustedBy)}</span><span class="pct"><b>{openAdjustment.adjustedBy}</b></span></span></dd></div>
				</dl>
			</section>
			<section><h4>Reason</h4><p class="pnote">{openAdjustment.reason}</p></section>
		{/if}
		{#snippet footer()}<button type="button" class="btn" onclick={() => (openAdjustment = null)}>Close</button>{/snippet}
	</SidePanel>

	<RequestPanel
		request={openRequest}
		role={(['custodian', 'admin', 'superadmin', 'instructor'].includes(role) ? role : 'admin') as StaffRole}
		onclose={() => (openRequestId = null)}
		onAction={(_a, r) => goto(`/${role}/requests?requestId=${r.id}`)}
	/>
</div>
