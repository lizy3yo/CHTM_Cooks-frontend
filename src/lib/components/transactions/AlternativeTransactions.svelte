<script lang="ts">
	import { neutralizeFormula } from '$lib/utils/csv';
	import { sizeAndCategory } from '$lib/utils/equipmentDisplay';
	import { openEquipment } from '$lib/stores/details.svelte';
	import RecordLink from '$lib/components/details/RecordLink.svelte';
	import PersonAvatar from '$lib/components/ui/PersonAvatar.svelte';
	import { onMount } from 'svelte';
	import { recallView, rememberView, onViewChange } from '$lib/stores/viewMemory.svelte';
	import { browser } from '$app/environment';
	import Skeleton from '$lib/components/ui/Skeleton.svelte';
	import { usersAPI, type UserResponse } from '$lib/api/users';
	import { inventoryItemsAPI, inventoryCategoriesAPI, uploadInventoryImage, type InventoryItem, type InventoryCategory } from '$lib/api/inventory';
	import { MAX_PHOTO_BYTES } from '$lib/utils/shrinkPhoto';
	import { classCodesAPI, type ClassCodeResponse } from '$lib/api/classCodes';
	import { getBorrowSettings } from '$lib/api/borrowSettings';
	import { CONFIDENTIAL_KEY, sinceReset } from '$lib/utils/confidentialStore';
	import { toastStore } from '$lib/stores/toast';
	import { authStore } from '$lib/stores/auth';
	import { get } from 'svelte/store';
	import { confirmStore } from '$lib/stores/confirm';
	import { donationsAPI, type DonationResponse, type CreateDonationRequest } from '$lib/api/donations';
	import { importsAPI, type DonationImportRow } from '$lib/api/imports';
	import DonationDeedPanel from './DonationDeedPanel.svelte';
	import DeedOfDonationModal from './DeedOfDonationModal.svelte';
	import SpreadsheetImportModal, { type ImportColumn } from '$lib/components/ui/SpreadsheetImportModal.svelte';
	import { peso } from '$lib/utils/deedOfDonation';
	import {
		walkInTransactionsAPI,
		watchWalkIns,
		type WalkInTransactionRecord
	} from '$lib/api/walkInTransactions';
	import {
		Plus,
		Search,
		Users,
		Package,
		Clock,
		CheckCircle2,
		Trash2,
		Lock,
		AlertCircle,
		Calendar,
		MapPin,
		RotateCcw,
		FileText,
		ShieldAlert,
		Sparkles,
		ChevronRight,
		X,
		Info,
		Heart,
		Upload,
		Download
	} from 'lucide-svelte';
	import '$lib/styles/redesign.css';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import { sizedItemImage } from '$lib/utils/itemImage';
	import { ChevronLeft, Minus, ArrowLeftRight, Gift, TriangleAlert, Check } from 'lucide-svelte';
	import Dialog from '$lib/components/ui/Dialog.svelte';
	import ItemInspectionModal from '$lib/components/custodian/ItemInspectionModal.svelte';
	import ItemImagePlaceholder from '$lib/components/ui/ItemImagePlaceholder.svelte';

	// ─── PROPS ───────────────────────────────────────────────────────────────
	// Shared by instructor, custodian, admin and superadmin.
	// readOnly hides every create/process action. manageWalkIns,
	// manageConfidential and manageDonations turn those tabs' actions back on
	// for a read-only role: admins record and return walk-ins, log and move
	// confidential requests along, and log donations.
	interface Props {
		role: 'instructor' | 'custodian' | 'admin' | 'superadmin';
		readOnly?: boolean;
		manageWalkIns?: boolean;
		manageConfidential?: boolean;
		manageDonations?: boolean;
	}

	let { role, readOnly = false, manageWalkIns = false, manageConfidential = false, manageDonations = false }: Props = $props();
	const canWalkIn = $derived(!readOnly || manageWalkIns);
	const canConfidential = $derived(!readOnly || manageConfidential);
	const canDonate = $derived(!readOnly || manageDonations);

	/** A staff name with their role, e.g. "Ana Reyes (Admin)". */
	const STAFF_ROLE: Record<string, string> = { custodian: 'Custodian', instructor: 'Instructor', admin: 'Admin', superadmin: 'Superadmin' };
	function staffLabel(name?: string | null, role?: string | null): string {
		if (!name) return '';
		return role && STAFF_ROLE[role] ? `${name} (${STAFF_ROLE[role]})` : name;
	}

	const roleLabel = $derived(
		{ instructor: 'Instructor', custodian: 'Custodian', admin: 'Admin', superadmin: 'Superadmin' }[role]
	);

	// ─── TYPES FOR STATE MANAGEMENT ──────────────────────────────────────────
	interface WalkInItem {
		id: string;
		name: string;
		category: string;
		quantity: number;
		selectedQty: number;
	}

	// Walk-in transactions are persisted server-side (see walkInTransactionsAPI).
	type WalkInTransaction = WalkInTransactionRecord;

	interface ConfidentialRequest {
		id: string;
		requesterName: string;
		requesterId: string;
		purpose: string;
		priority: 'Low' | 'Medium' | 'High' | 'Critical';
		confidentialityLevel: 'Confidential' | 'Strictly Confidential';
		borrowDate: string;
		returnDate: string;
		items: { itemId: string; name: string; quantity: number }[];
		status: 'preparing' | 'prepared' | 'dispatched' | 'resolved';
		dispatchedAt?: string;
		resolvedAt?: string;
		notes?: string;
	}

	// ─── STATE ───────────────────────────────────────────────────────────────
	const saved = recallView<{
		activeTab: 'walk-in' | 'confidential' | 'donations';
		walkInSearchQuery: string;
		walkInStatusFilter: 'all' | 'borrowed' | 'returned' | 'missing' | 'resolved';
		walkInPersonFilter: string;
		confidentialSearchQuery: string;
		confidentialStatusFilter: 'all' | 'preparing' | 'dispatched' | 'resolved';
		donationSearchQuery: string;
		walkInPage: number;
		confidentialPage: number;
		donationPage: number;
	}>();
	let activeTab = $state<'walk-in' | 'confidential' | 'donations'>(saved.activeTab ?? 'walk-in');

	// Collections loaded from APIs
	let studentsList = $state<UserResponse[]>([]);
	let adminList = $state<UserResponse[]>([]);
	let inventoryItems = $state<InventoryItem[]>([]);
	let classCodesList = $state<ClassCodeResponse[]>([]);

	// Walk-ins: render the last known list instantly (if this session has one),
	// then refresh in the background. Skeletons show only when nothing is known yet.
	const WALKIN_PARAMS = { limit: 500 };
	// No `browser` guard: on a full page load the peek returns the server-rendered
	// list (server and hydration alike), so the first HTML already has the table.
	const cachedWalkIns = walkInTransactionsAPI.peekCachedList(WALKIN_PARAMS);
	let walkIns = $state<WalkInTransaction[]>(cachedWalkIns?.walkIns ?? []);
	let walkInsLoading = $state(!cachedWalkIns);

	// Confidential requests live in this browser's localStorage, so read them synchronously.
	function readSavedConfidential(): ConfidentialRequest[] {
		if (!browser) return [];
		try {
			return JSON.parse(localStorage.getItem(CONFIDENTIAL_KEY) || '[]');
		} catch {
			return [];
		}
	}
	let confidentialRequests = $state<ConfidentialRequest[]>(readSavedConfidential());
	// Donations: start from the remembered/server-rendered list (same params as
	// fetchDonations) so the first render already shows the count.
	const DONATION_PARAMS = { limit: 500 };
	const cachedDonations = donationsAPI.peekCachedDonations(DONATION_PARAMS);
	let donations = $state<DonationResponse[]>(cachedDonations?.donations ?? []);

	// Filters
	let walkInSearchQuery = $state(saved.walkInSearchQuery ?? '');
	let walkInStatusFilter = $state<'all' | 'borrowed' | 'returned' | 'missing' | 'resolved'>(saved.walkInStatusFilter ?? 'all');
	let walkInPersonFilter = $state<string>(saved.walkInPersonFilter ?? ''); // '' = all people, otherwise a studentId
	let confidentialSearchQuery = $state(saved.confidentialSearchQuery ?? '');
	let confidentialStatusFilter = $state<'all' | 'preparing' | 'dispatched' | 'resolved'>(
		saved.confidentialStatusFilter ?? 'all'
	);
	let donationSearchQuery = $state(saved.donationSearchQuery ?? '');

	// Modals toggles
	let showWalkInModal = $state(false);
	let showReturnModal = $state(false);
	let showConfidentialModal = $state(false);
	let showDonationModal = $state(false);
	// Donations load on page open, so start in the loading state (no "0" flash)
	// unless a known list is already on screen.
	let donationsLoading = $state(!cachedDonations);
	// The first load after a known list was shown refreshes it in the background.
	let donationsShownFromCache = !!cachedDonations;
	let donationsLoaded = $state(false);

	// --- Item Donation Form State ---
	let donationAction = $state<'new_item' | 'add_to_existing'>('new_item');
	let donorName = $state('');
	let donationQuantity = $state(1);
	// Declared cost of one unit; blank when the donor did not state a value.
	let donationUnitCost = $state<number | null>(null);
	let donationUnit = $state('');
	let donationPurpose = $state('');
	let donationDate = $state(new Date().toLocaleDateString('en-CA'));
	let donationNotes = $state('');

	// Donation logging is a step-by-step wizard: 1) Donor  2) Item  3) Review.
	let donationStep = $state(1);

	// Existing item selection for donation
	let selectedDonationItem = $state<InventoryItem | null>(null);
	let donationItemSearchQuery = $state('');
	let showDonationItemDropdown = $state(false);

	// New item creation for donation
	let newItemName = $state('');
	let newItemCategory = $state('');
	let newItemSpecification = $state('');
	let newItemToolsEquipment = $state('');
	let newItemPicture = $state('');
	/** The photo picked for new donated equipment; sent when the donation is saved. */
	let newItemPhoto: File | null = null;
	let categoriesList = $state<InventoryCategory[]>([]);

	function handleDonationImageUpload(e: Event) {
		const input = e.target as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		if (!file.type.startsWith('image/')) {
			toastStore.error('Choose a photo (PNG, JPG or WEBP).');
			return;
		}
		if (file.size > MAX_PHOTO_BYTES) {
			toastStore.error('This photo is too large. Choose one up to 25 MB.');
			return;
		}
		clearDonationPhoto();
		newItemPhoto = file;
		newItemPicture = URL.createObjectURL(file);
	}

	function clearDonationPhoto() {
		if (newItemPicture.startsWith('blob:')) URL.revokeObjectURL(newItemPicture);
		newItemPhoto = null;
		newItemPicture = '';
	}

	let isSubmittingDonation = $state(false);

	// --- Donation import (Excel / CSV) ---
	let showDonationImport = $state(false);
	// Deed of donation: one deed with all of its items (the college's form).
	let showDeedModal = $state(false);
	const DONATION_IMPORT_COLUMNS: ImportColumn[] = [
		{ key: 'donorName', label: 'Donor', required: true, example: 'Hotel Sample Inc.', aliases: ['Donor Name', 'Donated By'] },
		{ key: 'itemName', label: 'Item', required: true, example: 'Dinner Plate', aliases: ['Item Name', 'Name'] },
		{ key: 'quantity', label: 'Quantity', required: true, type: 'integer', example: '50', aliases: ['Qty'] },
		{ key: 'unitCost', label: 'Unit Cost', type: 'number', example: '150', aliases: ['Cost', 'Price', 'Unit Price'] },
		{ key: 'date', label: 'Date Received', type: 'date', example: '2026-10-03', aliases: ['Date', 'Date Donated'] },
		{ key: 'category', label: 'Category', example: 'Tableware' },
		{ key: 'unit', label: 'Unit', example: 'pcs' },
		{ key: 'purpose', label: 'Purpose', example: 'Laboratory use' },
		{ key: 'notes', label: 'Notes' }
	];

	async function importDonationRows(rows: Record<string, string | number | undefined>[]): Promise<string> {
		const result = await importsAPI.donations(rows as unknown as DonationImportRow[]);
		donationsAPI.invalidateCache();
		return `${result.imported} donation${result.imported === 1 ? '' : 's'} recorded: ${result.units} units worth ${peso(result.totalValue)}. ${result.newItems} new inventory item${result.newItems === 1 ? ' was' : 's were'} created.`;
	}

	async function refreshDonationsAfterImport(): Promise<void> {
		donationsLoaded = false;
		await fetchDonations();
	}

	/** Replace one donation in the list, e.g. after its deed is signed. */
	function replaceDonation(updated: DonationResponse): void {
		donations = donations.map((d) => (d.id === updated.id ? { ...d, ...updated } : d));
	}

	async function fetchDonations() {
		if (donationsLoaded) return;
		// No skeleton when a known list is already on screen (first load only).
		if (donationsShownFromCache) donationsShownFromCache = false;
		else donationsLoading = true;
		try {
			const res = await donationsAPI.getAll(DONATION_PARAMS);
			donations = res.donations || [];
			donationsLoaded = true;
		} catch (err) {
			console.error('Failed to load donations:', err);
			toastStore.error('Failed to load donation records.');
		} finally {
			donationsLoading = false;
		}
	}

	function closeDonationModal() {
		showDonationModal = false;
		donationStep = 1;
	}

	// Advance the donation wizard, validating the current step.
	function goNextDonationStep() {
		if (donationStep === 1) {
			if (!donorName.trim()) {
				toastStore.error('Please enter the donor name or organization.');
				return;
			}
			if (!donationPurpose.trim()) {
				toastStore.error('Please enter the purpose of the donation.');
				return;
			}
			if (!donationDate) {
				toastStore.error('Please set the date received.');
				return;
			}
			donationStep = 2;
		} else if (donationStep === 2) {
			if (donationAction === 'new_item') {
				if (!newItemName.trim() || !newItemCategory.trim()) {
					toastStore.error('Please specify the new item name and category.');
					return;
				}
			} else if (!selectedDonationItem) {
				toastStore.error('Please select an existing inventory item.');
				return;
			}
			if (!donationQuantity || donationQuantity <= 0) {
				toastStore.error('Please enter a valid quantity.');
				return;
			}
			donationStep = 3;
		}
	}

	async function handleCreateDonation() {
		if (!donorName.trim()) {
			toastStore.error('Please enter donor name or organization.');
			return;
		}
		if (donationQuantity <= 0) {
			toastStore.error('Please enter a valid quantity.');
			return;
		}

		isSubmittingDonation = true;
		try {
			let payload: CreateDonationRequest;
			if (donationAction === 'add_to_existing') {
				if (!selectedDonationItem) {
					toastStore.error('Please select an existing inventory item.');
					isSubmittingDonation = false;
					return;
				}
				payload = {
					inventoryAction: 'add_to_existing',
					donorName: donorName.trim(),
					quantity: donationQuantity,
					unit: donationUnit.trim() || undefined,
					purpose: donationPurpose.trim() || 'Item donation to CHTM laboratory',
					date: donationDate,
					notes: donationNotes.trim() || undefined,
					unitCost: donationUnitCost ?? undefined,
					inventoryItemId: selectedDonationItem.id
				};
			} else {
				if (!newItemName.trim() || !newItemCategory.trim()) {
					toastStore.error('Please specify new item name and category.');
					isSubmittingDonation = false;
					return;
				}
				const photoUrl = newItemPhoto ? (await uploadInventoryImage(newItemPhoto)).url : undefined;
				payload = {
					inventoryAction: 'new_item',
					itemName: newItemName.trim(),
					category: newItemCategory.trim(),
					specification: newItemSpecification.trim() || undefined,
					toolsOrEquipment: newItemToolsEquipment.trim() || undefined,
					picture: photoUrl,
					donorName: donorName.trim(),
					quantity: donationQuantity,
					unit: donationUnit.trim() || undefined,
					purpose: donationPurpose.trim() || 'Item donation to CHTM laboratory',
					date: donationDate,
					notes: donationNotes.trim() || undefined,
					unitCost: donationUnitCost ?? undefined
				};
			}

			await donationsAPI.create(payload);
			toastStore.success(`Donation from "${donorName}" recorded successfully!`);

			// Reset modal form
			showDonationModal = false;
			donationStep = 1;
			donorName = '';
			donationQuantity = 1;
			donationUnitCost = null;
			donationUnit = '';
			donationPurpose = '';
			donationNotes = '';
			selectedDonationItem = null;
			newItemName = '';
			newItemCategory = '';
			newItemSpecification = '';
			newItemToolsEquipment = '';
			clearDonationPhoto();

			donationsLoaded = false;
			await fetchDonations();

			// Refresh inventory items
			inventoryItems = await loadAllEquipment(true);
		} catch (err: any) {
			console.error(err);
			toastStore.error(err.message || 'Failed to record donation.');
		} finally {
			isSubmittingDonation = false;
		}
	}

	// --- Walk-in Checkout Form State ---
	let selectedStudent = $state<UserResponse | null>(null);
	let isCustomBorrower = $state(false);
	let customStudentName = $state('');
	let customStudentID = $state('');
	let customStudentEmail = $state('');
	let studentSearchVal = $state('');
	let showStudentDropdown = $state(false);

	let selectedClassCode = $state('');
	let usageLocation = $state<'school' | 'outdoor'>('school');
	let purpose = $state('');
	let returnDate = $state('');
	let itemSearchQuery = $state('');
	let walkInCart = $state<WalkInItem[]>([]);

	// Walk-in checkout is a step-by-step wizard: 1) Borrower  2) Equipment  3) Review.
	let walkInStep = $state(1);
	let walkInCategoryFilter = $state('all');
	let walkInSortBy = $state<'name' | 'category' | 'availability'>('name');

	// --- Return Form State (uses the same inspection checklist as student returns) ---
	let selectedWalkIn = $state<WalkInTransaction | null>(null);

	type ItemInspectionResult = {
		itemId: string;
		status: 'good' | 'damaged' | 'missing';
		notes: string;
		replacementQuantity?: number;
		dueDate?: string;
		additionalReturned?: number;
	};

	// --- Detail modals (row click on any tab) ---
	// Keep only the id and read the live record, so the window updates after an
	// action taken inside it (e.g. Release, Return).
	let detailWalkInId = $state<string | null>(null);
	let detailConfidentialId = $state<string | null>(null);
	let detailDonationId = $state<string | null>(null);
	const detailWalkIn = $derived(walkIns.find((w) => w.id === detailWalkInId) ?? null);
	const detailConfidential = $derived(
		confidentialRequests.find((c) => c.id === detailConfidentialId) ?? null
	);
	const detailDonation = $derived(donations.find((d) => d.id === detailDonationId) ?? null);

	function closeDetails() {
		detailWalkInId = null;
		detailConfidentialId = null;
		detailDonationId = null;
	}

	// ─── ITEM PHOTOS ─────────────────────────────────────────────────────────
	// Walk-ins and donations arrive with their photo from the backend.
	// Confidential requests live in localStorage with only an item id, so their
	// photos are fetched from inventory when the details window opens.
	let itemPictures = $state<Record<string, string | null>>({});
	let brokenPictures = $state<Record<string, true>>({});

	function pictureFor(itemId: string, known?: string | null): string | null {
		const url = known ?? itemPictures[itemId] ?? null;
		return url && !brokenPictures[url] ? url : null;
	}

	$effect(() => {
		const req = detailConfidential;
		if (!req) return;
		const missing = req.items
			.map((i) => i.itemId)
			.filter((id) => id && !(id in itemPictures));
		if (missing.length === 0) return;

		// Use the inventory list if it's already loaded, then fetch the rest.
		const found: Record<string, string | null> = {};
		const toFetch: string[] = [];
		for (const id of missing) {
			const local = inventoryItems.find((inv) => inv.id === id);
			if (local) found[id] = local.picture ?? null;
			else toFetch.push(id);
		}
		if (Object.keys(found).length) itemPictures = { ...itemPictures, ...found };

		for (const id of toFetch) {
			itemPictures = { ...itemPictures, [id]: null }; // mark as requested
			inventoryItemsAPI
				.getById(id)
				.then((inv) => (itemPictures = { ...itemPictures, [id]: inv?.picture ?? null }))
				.catch(() => {});
		}
	});

	// --- Confidential Request Form State ---
	let selectedAdmin = $state<UserResponse | null>(null);
	let isCustomAdmin = $state(false);
	let customAdminName = $state('');
	let adminSearchVal = $state('');
	let showAdminDropdown = $state(false);

	let confidentialPurpose = $state('');
	let requestPriority = $state<'Low' | 'Medium' | 'High' | 'Critical'>('Medium');
	let confidentialityLevel = $state<'Confidential' | 'Strictly Confidential'>('Confidential');
	let confidentialReturnDate = $state('');
	let confidentialCart = $state<WalkInItem[]>([]);

	// Confidential request is a step-by-step wizard: 1) Requester  2) Equipment  3) Review.
	let confidentialStep = $state(1);
	let confidentialCategoryFilter = $state('all');
	let confidentialSortBy = $state<'name' | 'category' | 'availability'>('name');

	const todayDateStr = new Date().toLocaleDateString('en-CA');
	let maxAllowedDays = $state(30);

	function addDaysToDateStr(baseDateStr: string, days: number): string {
		const [year, month, day] = baseDateStr.split('-').map(Number);
		const d = new Date(year, month - 1, day);
		d.setDate(d.getDate() + days);
		return d.toLocaleDateString('en-CA');
	}

	const maxReturnDateStr = $derived(addDaysToDateStr(todayDateStr, maxAllowedDays));
	/** "Return by" a day means any time that day in the lab, so it is only overdue the day after. */
	const endOfDay = (day: string) => new Date(`${day}T23:59:00+08:00`).toISOString();

	// Autocomplete searches
	const filteredStudents = $derived(
		studentsList.filter(
			(s) =>
				`${s.firstName} ${s.lastName}`.toLowerCase().includes(studentSearchVal.toLowerCase()) ||
				s.email.toLowerCase().includes(studentSearchVal.toLowerCase()) ||
				s.id.toLowerCase().includes(studentSearchVal.toLowerCase())
		)
	);

	const filteredAdmins = $derived(
		adminList.filter(
			(a) =>
				`${a.firstName} ${a.lastName}`.toLowerCase().includes(adminSearchVal.toLowerCase()) ||
				a.email.toLowerCase().includes(adminSearchVal.toLowerCase())
		)
	);

	const filteredInventory = $derived(
		inventoryItems.filter(
			(item) =>
				item.name.toLowerCase().includes(itemSearchQuery.toLowerCase()) &&
				!item.archived &&
				item.quantity + (item.donations ?? 0) > 0
		)
	);

	// Available stock for a walk-in item (on-hand quantity + donated stock).
	const walkInAvailable = (item: InventoryItem) => item.quantity + (item.donations ?? 0);

	// Distinct categories for the equipment-picker filter.
	const walkInCategories = $derived.by(() => {
		const set = new Set<string>();
		for (const it of inventoryItems) if (!it.archived) set.add(it.category);
		return Array.from(set).sort();
	});

	// Catalog-style equipment list for the picker step: search + category + sort.
	const walkInEquipmentList = $derived.by(() => {
		const q = itemSearchQuery.trim().toLowerCase();
		const list = inventoryItems.filter(
			(item) =>
				!item.archived &&
				walkInAvailable(item) > 0 &&
				(walkInCategoryFilter === 'all' || item.category === walkInCategoryFilter) &&
				(q === '' ||
					item.name.toLowerCase().includes(q) ||
					item.category.toLowerCase().includes(q) ||
					(item.specification ?? '').toLowerCase().includes(q))
		);
		const sorted = [...list];
		if (walkInSortBy === 'name') {
			sorted.sort((a, b) => a.name.localeCompare(b.name));
		} else if (walkInSortBy === 'category') {
			sorted.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
		} else {
			sorted.sort((a, b) => walkInAvailable(b) - walkInAvailable(a));
		}
		return sorted;
	});

	// Catalog-style equipment list for the confidential-request picker step.
	const confidentialEquipmentList = $derived.by(() => {
		const q = itemSearchQuery.trim().toLowerCase();
		const list = inventoryItems.filter(
			(item) =>
				!item.archived &&
				walkInAvailable(item) > 0 &&
				(confidentialCategoryFilter === 'all' || item.category === confidentialCategoryFilter) &&
				(q === '' ||
					item.name.toLowerCase().includes(q) ||
					item.category.toLowerCase().includes(q) ||
					(item.specification ?? '').toLowerCase().includes(q))
		);
		const sorted = [...list];
		if (confidentialSortBy === 'name') {
			sorted.sort((a, b) => a.name.localeCompare(b.name));
		} else if (confidentialSortBy === 'category') {
			sorted.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
		} else {
			sorted.sort((a, b) => walkInAvailable(b) - walkInAvailable(a));
		}
		return sorted;
	});

	// Stats Computations
	const walkInStats = $derived.by(() => {
		const total = walkIns.length;
		const active = walkIns.filter((w) => w.status === 'borrowed').length;
		const returned = walkIns.filter((w) => w.status === 'returned').length;
		return { total, active, returned };
	});

	const confidentialStats = $derived.by(() => {
		const total = confidentialRequests.length;
		const pending = confidentialRequests.filter(
			(c) => c.status === 'preparing' || c.status === 'prepared'
		).length;
		const active = confidentialRequests.filter((c) => c.status === 'dispatched').length;
		return { total, pending, active };
	});

	const filteredDonationInventory = $derived(
		inventoryItems.filter(
			(item) =>
				item.name.toLowerCase().includes(donationItemSearchQuery.toLowerCase()) &&
				!item.archived
		)
	);

	const filteredDonations = $derived.by(() => {
		let result = donations;
		if (donationSearchQuery.trim()) {
			const query = donationSearchQuery.toLowerCase().trim();
			result = result.filter(
				(d) =>
					d.donorName.toLowerCase().includes(query) ||
					d.itemName.toLowerCase().includes(query) ||
					(d.purpose && d.purpose.toLowerCase().includes(query)) ||
					(d.receiptNumber && d.receiptNumber.toLowerCase().includes(query)) ||
					(d.deed?.reference && d.deed.reference.toLowerCase().includes(query)) ||
					(d.deed?.orNumber && d.deed.orNumber.toLowerCase().includes(query))
			);
		}
		return result;
	});

	const donationStats = $derived.by(() => {
		const total = donations.length;
		const totalUnits = donations.reduce((sum, d) => sum + (d.quantity || 0), 0);
		const addedToExisting = donations.filter((d) => d.inventoryAction === 'add_to_existing').length;
		return { total, totalUnits, addedToExisting };
	});

	// Filtered lists
	const displayWalkIns = $derived(
		walkIns.filter((w) => {
			const matchesSearch =
				w.studentName.toLowerCase().includes(walkInSearchQuery.toLowerCase()) ||
				w.studentId.toLowerCase().includes(walkInSearchQuery.toLowerCase()) ||
				w.items.some((i) => i.name.toLowerCase().includes(walkInSearchQuery.toLowerCase()));
			const matchesStatus = walkInStatusFilter === 'all' || w.status === walkInStatusFilter;
			const matchesPerson = walkInPersonFilter === '' || w.studentId === walkInPersonFilter;
			return matchesSearch && matchesStatus && matchesPerson;
		})
	);

	// Unique people appearing in the walk-in transactions (for the Person filter).
	const walkInPeople = $derived.by(() => {
		const map = new Map<string, string>();
		for (const w of walkIns) if (w.studentId) map.set(w.studentId, w.studentName);
		return [...map.entries()]
			.map(([id, name]) => ({ id, name }))
			.sort((a, b) => a.name.localeCompare(b.name));
	});

	// Export the currently-filtered walk-in transactions (respects person, status,
	// and search) to a CSV the custodian can open in Excel.
	function exportWalkIns() {
		const rows = displayWalkIns;
		if (rows.length === 0) {
			toastStore.error('No walk-in transactions match the current filters.');
			return;
		}
		const headers = [
			'Transaction ID', 'Student Name', 'Student ID', 'Email', 'Class Code',
			'Purpose', 'Usage Location', 'Borrow Date', 'Return Date', 'Status', 'Items', 'Notes'
		];
		const esc = (v: unknown) => `"${neutralizeFormula(String(v ?? '')).replace(/"/g, '""')}"`;
		const lines = [headers.map(esc).join(',')];
		for (const w of rows) {
			const items = w.items.map((i) => `${i.name} x${i.quantity}`).join('; ');
			lines.push(
				[w.id, w.studentName, w.studentId, w.email, w.classCode, w.purpose,
				 w.usageLocation, w.borrowDate, w.returnDate, w.status, items, w.notes ?? '']
					.map(esc)
					.join(',')
			);
		}
		const csv = '﻿' + lines.join('\r\n'); // BOM so Excel reads UTF-8 correctly
		const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
		const url = URL.createObjectURL(blob);
		const who = walkInPersonFilter
			? (walkInPeople.find((p) => p.id === walkInPersonFilter)?.name ?? 'person').replace(/\s+/g, '-')
			: 'all-people';
		const a = document.createElement('a');
		a.href = url;
		a.download = `walk-in-transactions-${who}.csv`;
		a.click();
		URL.revokeObjectURL(url);
		toastStore.success(`Exported ${rows.length} walk-in transaction${rows.length === 1 ? '' : 's'}.`);
	}

	const displayConfidentialRequests = $derived(
		confidentialRequests.filter((c) => {
			const matchesSearch =
				c.requesterName.toLowerCase().includes(confidentialSearchQuery.toLowerCase()) ||
				c.purpose.toLowerCase().includes(confidentialSearchQuery.toLowerCase());
			const matchesStatus =
				confidentialStatusFilter === 'all' || c.status === confidentialStatusFilter;
			return matchesSearch && matchesStatus;
		})
	);

	// ─── PAGINATION (10 per page on every tab) ───────────────────────────────
	const PAGE_SIZE = 10;
	let walkInPage = $state(saved.walkInPage ?? 1);
	let confidentialPage = $state(saved.confidentialPage ?? 1);
	let donationPage = $state(saved.donationPage ?? 1);

	const pageCount = (total: number) => Math.max(1, Math.ceil(total / PAGE_SIZE));
	const pageSlice = <T,>(list: T[], page: number) =>
		list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

	const walkInPages = $derived(pageCount(displayWalkIns.length));
	const confidentialPages = $derived(pageCount(displayConfidentialRequests.length));
	const donationPages = $derived(pageCount(filteredDonations.length));

	const pagedWalkIns = $derived(pageSlice(displayWalkIns, walkInPage));
	const pagedConfidential = $derived(pageSlice(displayConfidentialRequests, confidentialPage));
	const pagedDonations = $derived(pageSlice(filteredDonations, donationPage));

	// Back to page 1 whenever a tab's search or filters change (not on open, so
	// a remembered page survives).
	onViewChange(() => [walkInSearchQuery, walkInStatusFilter, walkInPersonFilter], () => (walkInPage = 1));
	onViewChange(() => [confidentialSearchQuery, confidentialStatusFilter], () => (confidentialPage = 1));
	onViewChange(() => [donationSearchQuery], () => (donationPage = 1));

	// Keep each page in range when records are returned, resolved or refreshed;
	// not while a list is still loading (it is empty, which would undo a restored page).
	$effect(() => {
		if (!walkInsLoading && walkInPage > walkInPages) walkInPage = walkInPages;
		if (confidentialPage > confidentialPages) confidentialPage = confidentialPages;
		if (!donationsLoading && donationPage > donationPages) donationPage = donationPages;
	});

	rememberView(() => ({
		activeTab,
		walkInSearchQuery,
		walkInStatusFilter,
		walkInPersonFilter,
		confidentialSearchQuery,
		confidentialStatusFilter,
		donationSearchQuery,
		walkInPage,
		confidentialPage,
		donationPage
	}));

	// ─── DISPLAY HELPERS ─────────────────────────────────────────────────────
	const MAX_ITEMS_SHOWN = 3;

	// Column widths, shared by each table and its loading skeleton so nothing
	// jumps when the data arrives. Literal strings so Tailwind generates them.
	// The first column of every table is the row number (#).
	const WALKIN_COLS = ['w-[5%]', 'w-[14%]', 'w-[23%]', 'w-[10%]', 'w-[22%]', 'w-[14%]', 'w-[12%]'];
	const WALKIN_COLS_READONLY = ['w-[5%]', 'w-[15%]', 'w-[26%]', 'w-[11%]', 'w-[26%]', 'w-[17%]'];
	const CONF_COLS = ['w-[5%]', 'w-[20%]', 'w-[20%]', 'w-[18%]', 'w-[12%]', 'w-[12%]', 'w-[13%]'];
	const CONF_COLS_READONLY = ['w-[5%]', 'w-[23%]', 'w-[24%]', 'w-[20%]', 'w-[14%]', 'w-[14%]'];
	const DONATION_COLS = ['w-[5%]', 'w-[16%]', 'w-[19%]', 'w-[19%]', 'w-[9%]', 'w-[13%]', 'w-[19%]'];

	const walkInCols = $derived(canWalkIn ? WALKIN_COLS : WALKIN_COLS_READONLY);
	const confCols = $derived(canConfidential ? CONF_COLS : CONF_COLS_READONLY);

	// Row numbers keep counting across pages (page 2 starts at 11).
	const rowNumber = (page: number, index: number) => (page - 1) * PAGE_SIZE + index + 1;

	// Rows open their details window on click or Enter/Space.
	function rowKeydown(e: KeyboardEvent, open: () => void) {
		// Ignore keys pressed on a button inside the row (e.g. Return) so it keeps working.
		if (e.target !== e.currentTarget) return;
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			open();
		}
	}

	// Skeletons only while nothing is on screen yet; a background refresh keeps the table.
	const showWalkInSkeleton = $derived(walkInsLoading && walkIns.length === 0);
	const showDonationSkeleton = $derived(donationsLoading && donations.length === 0);

	function fmtDate(value: string | null | undefined): string {
		if (!value) return '—';
		return new Date(value).toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		});
	}

	function fmtTime(value: string | null | undefined): string {
		if (!value) return '';
		return new Date(value).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
	}

	// Registered students are stored with their numeric account id and their school email.
	function isRegisteredBorrower(tx: WalkInTransaction): boolean {
		return /^\d+$/.test(tx.studentId) && Boolean(tx.email);
	}

	// Second line under the borrower name: the school email for students,
	// the guest ID and email (whichever exist) for guests. Never the internal account id.
	function borrowerLine(tx: WalkInTransaction): string {
		if (isRegisteredBorrower(tx)) return tx.email;
		const guestId = tx.studentId && tx.studentId !== 'GUEST' ? tx.studentId : '';
		return ['Guest', guestId, tx.email].filter(Boolean).join(' · ');
	}

	function hasClass(tx: WalkInTransaction): boolean {
		return Boolean(tx.classCode) && tx.classCode !== 'N/A (Guest)';
	}

	function fmtDateTime(value: string | null | undefined): string {
		if (!value) return '—';
		return `${fmtDate(value)} · ${fmtTime(value)}`;
	}

	/**
	 * The inspection checklist stores each item's result as
	 * "[Quantities - Good: 1, Damaged: 1, Missing: 0] Over-return: +1 | Remarks: cracked rim".
	 * Split it back into parts for the details window.
	 */
	function parseInspection(notes: string | null | undefined) {
		if (!notes) return null;
		const q = notes.match(/Good:\s*(\d+),\s*Damaged:\s*(\d+),\s*Missing:\s*(\d+)/);
		const remarks = notes.match(/\|\s*Remarks:\s*(.*)$/s)?.[1]?.trim() ?? '';
		if (!q) return { good: null, damaged: null, missing: null, remarks: notes };
		return { good: Number(q[1]), damaged: Number(q[2]), missing: Number(q[3]), remarks };
	}

	function itemsTooltip(items: { name: string; quantity: number }[]): string {
		return items.map((i) => `${i.quantity}× ${i.name}`).join('\n');
	}

	// ─── INITIALIZATION ──────────────────────────────────────────────────────
	onMount(async () => {
		// The dashboard's "Process walk-in" button links here with ?new=walkin.
		if (canWalkIn && new URLSearchParams(window.location.search).get('new') === 'walkin') {
			showWalkInModal = true;
			history.replaceState(history.state, '', window.location.pathname);
		}
		// 1. What's on screen first, together (the backend is small, so extra
		//    requests would queue ahead of the table).
		await Promise.allSettled([refreshWalkIns(), fetchDonations()]);

		// 2. Lists the create/process forms need, in the background.
		//    View-only roles never open those forms, so they skip this.
		if (canWalkIn || canConfidential || canDonate) await loadFormReferences();
	});

	// Live updates: a walk-in recorded or returned by someone else, or a
	// donation encoded elsewhere, shows here without a reload.
	onMount(() => {
		const stopWalkIns = watchWalkIns(() => void refreshWalkIns());
		const stopDonations = donationsAPI.subscribeToChanges(() => void refreshDonations());

		return () => {
			stopWalkIns();
			stopDonations();
		};
	});

	/** Re-read donations quietly; the list on screen stays put while it loads. */
	async function refreshDonations(): Promise<void> {
		if (!donationsLoaded) return;
		try {
			const res = await donationsAPI.getAll({ limit: 500 });
			donations = res.donations || [];
		} catch (err) {
			console.error('Failed to refresh donations:', err);
		}
	}

	async function refreshWalkIns(): Promise<void> {
		try {
			const res = await walkInTransactionsAPI.list(WALKIN_PARAMS);
			walkIns = res.walkIns || [];
		} catch (err) {
			console.error('Failed to load walk-in transactions:', err);
			// Keep showing a remembered list if we have one; only warn when there is nothing.
			if (walkIns.length === 0) toastStore.error('Failed to load walk-in transactions.');
		} finally {
			walkInsLoading = false;
		}
	}

	// The pickers need every student and every piece of equipment, not one page
	// of them: the inventory API gives at most 200 per read.
	async function loadAllStudents(): Promise<UserResponse[]> {
		let res = await usersAPI.getAll({ role: 'student', limit: 1000 });
		if (res.pagination.total > res.users.length) res = await usersAPI.getAll({ role: 'student', limit: res.pagination.total });
		return res.users || [];
	}
	async function loadAllEquipment(forceRefresh = false): Promise<InventoryItem[]> {
		const first = await inventoryItemsAPI.getAll({ limit: 200, forceRefresh });
		const rest = await Promise.all(
			Array.from({ length: Math.max(0, (first.pages || 1) - 1) }, (_, k) => inventoryItemsAPI.getAll({ page: k + 2, limit: 200, forceRefresh }))
		);
		return [first, ...rest].flatMap((r) => r.items ?? []);
	}

	async function loadFormReferences(): Promise<void> {
		try {
			// Load data from APIs
			const [students, adminsRes, instructorsRes, equipment, classesRes, categoriesRes] = await Promise.all([
				loadAllStudents(),
				usersAPI.getAll({ role: 'superadmin', limit: 50 }),
				usersAPI.getAll({ role: 'instructor', limit: 50 }),
				loadAllEquipment(),
				classCodesAPI.getAll({ limit: 1000 }),
				inventoryCategoriesAPI.getAll({ includeArchived: false })
			]);

			studentsList = students;
			// Combine Superadmins and Instructors as administrators
			adminList = [...(adminsRes.users || []), ...(instructorsRes.users || [])];
			// Instructors see only their own students, not other staff: the
			// requester they can pick is themselves (or "Other staff" by name).
			const me = get(authStore).user;
			// Admins aren't in that list either, so they can pick themselves too.
			if ((role === 'instructor' || role === 'admin') && me && !adminList.some((a) => a.id === me.id)) {
				adminList = [...adminList, { emailVerified: true, ...me } as unknown as UserResponse];
			}
			inventoryItems = equipment;
			classCodesList = classesRes.classCodes || [];
			categoriesList = categoriesRes.categories || [];

			try {
				const settings = await getBorrowSettings();
				maxAllowedDays = settings.allowExtendedBorrowing
					? settings.maxExtendedDays
					: settings.maxStandardDays;
				// Activity was reset on the server: drop what this browser kept from before.
				const kept = sinceReset(confidentialRequests, settings.dataResetAt);
				if (kept.length !== confidentialRequests.length) {
					confidentialRequests = kept;
					saveConfidential();
				}
			} catch (policyErr) {
				console.error('Failed to load borrowing policy settings:', policyErr);
			}
		} catch (error) {
			console.error('Failed to load transaction data sources', error);
			toastStore.error('Could not load some references. Fallbacks enabled.', 'Warning');
		}
	}

	function saveConfidential() {
		localStorage.setItem(CONFIDENTIAL_KEY, JSON.stringify(confidentialRequests));
	}

	// ─── ACTIONS: WALK-IN WORKFLOW ───────────────────────────────────────────
	function handleStudentSelect(student: UserResponse) {
		selectedStudent = student;
		studentSearchVal = `${student.firstName} ${student.lastName}`;
		showStudentDropdown = false;
		isCustomBorrower = false;
	}

	function addToWalkInCart(item: InventoryItem) {
		const exists = walkInCart.find((i) => i.id === item.id);
		if (exists) {
			if (exists.selectedQty < item.quantity + (item.donations ?? 0)) {
				exists.selectedQty += 1;
			} else {
				toastStore.warning(`Cannot exceed the pieces available for ${item.name}.`);
			}
		} else {
			walkInCart.push({
				id: item.id,
				name: item.name,
				category: item.category,
				quantity: item.quantity + (item.donations ?? 0),
				selectedQty: 1
			});
		}
	}

	function removeFromWalkInCart(itemId: string) {
		walkInCart = walkInCart.filter((i) => i.id !== itemId);
	}

	// Advance the wizard, validating the current step before moving on.
	function goNextWalkInStep() {
		if (walkInStep === 1) {
			if (isCustomBorrower) {
				if (!customStudentName.trim() || !customStudentEmail.trim()) {
					toastStore.error('Guest full name and email are required.');
					return;
				}
			} else {
				if (!selectedStudent) {
					toastStore.error('Choose the student from the list first.');
					return;
				}
				if (!selectedClassCode) {
					toastStore.error('Choose the class first.');
					return;
				}
			}
			if (!returnDate) {
				toastStore.error('Please set a return date deadline.');
				return;
			}
			if (returnDate < todayDateStr) {
				toastStore.error('Return date cannot be in the past.');
				return;
			}
			if (returnDate > maxReturnDateStr) {
				toastStore.error(`Return date exceeds the ${maxAllowedDays}-day maximum.`);
				return;
			}
			walkInStep = 2;
		} else if (walkInStep === 2) {
			if (walkInCart.length === 0) {
				toastStore.error('Add at least one item to the basket.');
				return;
			}
			walkInStep = 3;
		}
	}

	async function submitWalkInCheckout() {
		let name = '';
		let sid = '';
		let email = '';

		if (isCustomBorrower) {
			if (!customStudentName.trim() || !customStudentEmail.trim()) {
				toastStore.error('Guest full name and email are required.');
				return;
			}
			name = customStudentName;
			// Guests may not have a school ID — default to a clear placeholder.
			sid = customStudentID.trim() || 'GUEST';
			email = customStudentEmail;
		} else {
			if (!selectedStudent) {
				toastStore.error('Choose the student from the list first.');
				return;
			}
			name = `${selectedStudent.firstName} ${selectedStudent.lastName}`;
			sid = selectedStudent.id;
			email = selectedStudent.email;
		}

		if (!selectedClassCode && !isCustomBorrower) {
			toastStore.error('Choose the class first.');
			return;
		}

		if (walkInCart.length === 0) {
			toastStore.error('Please add at least one item to the borrow cart.');
			return;
		}

		if (!returnDate) {
			toastStore.error('Please specify a return date.');
			return;
		}

		if (returnDate < todayDateStr) {
			toastStore.error('Return date cannot be in the past. Please select today or a future date.');
			return;
		}

		if (returnDate > maxReturnDateStr) {
			toastStore.error(
				`Return date exceeds maximum allowed borrowing duration of ${maxAllowedDays} days.`
			);
			return;
		}

		const ok = await confirmStore.confirm({
			title: 'Lend this equipment?',
			message: `${name} takes ${walkInCart.reduce((sum, i) => sum + i.selectedQty, 0)} ${walkInCart.reduce((sum, i) => sum + i.selectedQty, 0) === 1 ? 'piece' : 'pieces'} of equipment now, without an instructor's approval.`,
			type: 'warning',
			confirmText: 'Lend now',
			cancelText: 'Cancel'
		});

		if (!ok) return;

		try {
			// The server records the walk-in and takes the units off the shelf
			// in one step (and refuses units promised to approved requests).
			const created = await walkInTransactionsAPI.create({
				studentName: name,
				studentId: sid,
				studentUserId: isCustomBorrower ? null : selectedStudent?.id,
				email: email,
				classCode: selectedClassCode || 'N/A (Guest)',
				purpose: purpose || 'Walk-in checkout',
				usageLocation,
				returnDate: endOfDay(returnDate),
				items: walkInCart.map((i) => ({
					itemId: i.id,
					name: i.name,
					quantity: i.selectedQty,
					category: i.category
				}))
			});

			walkIns = [created, ...walkIns];

			// Refresh local inventory cache
			inventoryItems = await loadAllEquipment();

			toastStore.success(`Equipment lent to ${name}.`);
			closeWalkInModal();
		} catch (err) {
			console.error(err);
			toastStore.error(
				err instanceof Error && err.message ? err.message : 'The walk-in could not be recorded. Please try again.',
				'Walk-in not recorded'
			);
		}
	}

	function closeWalkInModal() {
		showWalkInModal = false;
		selectedStudent = null;
		isCustomBorrower = false;
		customStudentName = '';
		customStudentID = '';
		customStudentEmail = '';
		studentSearchVal = '';
		selectedClassCode = '';
		purpose = '';
		returnDate = '';
		walkInCart = [];
		walkInStep = 1;
		itemSearchQuery = '';
		walkInCategoryFilter = 'all';
		walkInSortBy = 'name';
	}

	// ─── ACTIONS: RETURN & INSPECTION ────────────────────────────────────────
	function openReturnModal(tx: WalkInTransaction) {
		detailWalkInId = null; // opening the return from the details window closes it
		selectedWalkIn = tx;
		showReturnModal = true;
	}

	// Items for the return checklist, with each item's inventory photo.
	const returnItems = $derived(
		selectedWalkIn
			? selectedWalkIn.items.map((i) => ({ ...i, picture: i.picture ?? undefined }))
			: []
	);

	function closeReturnModal() {
		showReturnModal = false;
		selectedWalkIn = null;
	}

	/**
	 * Submit handler for the shared return inspection checklist.
	 * The server closes the walk-in and puts the good units (plus any extra
	 * units handed in) back on the shelf in one step, and refuses a second
	 * return, so stock is never restocked twice.
	 * Errors are re-thrown so the checklist can show them, like student returns.
	 */
	async function submitWalkInInspection(inspections: ItemInspectionResult[]): Promise<void> {
		const tx = selectedWalkIn;
		if (!tx) return;

		try {
			const updated = await walkInTransactionsAPI.markReturned(tx.id, {
				items: inspections.map((i) => ({
					itemId: i.itemId,
					inspectionStatus: i.status,
					notes: i.notes,
					replacementQuantity: i.replacementQuantity,
					dueDate: i.dueDate,
					additionalReturned: i.additionalReturned ?? 0
				}))
			});
			walkIns = walkIns.map((w) => (w.id === updated.id ? updated : w));

			closeReturnModal();

			const hasIssues = inspections.some((i) => i.status !== 'good');
			{
				toastStore.success(
					hasIssues
						? 'Return recorded. Good units went back on the shelf; damaged or missing units are noted on the walk-in.'
						: 'All items returned in good condition and back on the shelf.',
					'Return Logged'
				);
			}

			// Refresh the local inventory list used by the checkout form.
			if (canWalkIn) {
				loadAllEquipment()
					.then((items) => (inventoryItems = items))
					.catch(() => {});
			}
		} catch (err) {
			console.error('Failed to submit walk-in return:', err);
			toastStore.error(err instanceof Error ? err.message : 'Failed to submit return records.');
			throw err;
		}
	}

	// ─── ACTIONS: CONFIDENTIAL WORKFLOW ──────────────────────────────────────
	function handleAdminSelect(admin: UserResponse) {
		selectedAdmin = admin;
		adminSearchVal = `${admin.firstName} ${admin.lastName}`;
		showAdminDropdown = false;
		isCustomAdmin = false;
	}

	function addToConfidentialCart(item: InventoryItem) {
		const exists = confidentialCart.find((i) => i.id === item.id);
		if (exists) {
			if (exists.selectedQty < item.quantity + (item.donations ?? 0)) {
				exists.selectedQty += 1;
			} else {
				toastStore.warning(`Cannot exceed the pieces available for ${item.name}.`);
			}
		} else {
			confidentialCart.push({
				id: item.id,
				name: item.name,
				category: item.category,
				quantity: item.quantity + (item.donations ?? 0),
				selectedQty: 1
			});
		}
	}

	function removeFromConfidentialCart(itemId: string) {
		confidentialCart = confidentialCart.filter((i) => i.id !== itemId);
	}

	// Advance the confidential-request wizard, validating the current step.
	function goNextConfidentialStep() {
		if (confidentialStep === 1) {
			if (isCustomAdmin) {
				if (!customAdminName.trim()) {
					toastStore.error('Requester name is required.');
					return;
				}
			} else if (!selectedAdmin) {
				toastStore.error('Please select an administrator.');
				return;
			}
			if (!confidentialPurpose.trim()) {
				toastStore.error('Please specify a secure activity purpose.');
				return;
			}
			if (!confidentialReturnDate) {
				toastStore.error('Please set an expected return deadline.');
				return;
			}
			if (confidentialReturnDate < todayDateStr) {
				toastStore.error('Return deadline cannot be in the past.');
				return;
			}
			if (confidentialReturnDate > maxReturnDateStr) {
				toastStore.error(`Return deadline exceeds the ${maxAllowedDays}-day maximum.`);
				return;
			}
			confidentialStep = 2;
		} else if (confidentialStep === 2) {
			if (confidentialCart.length === 0) {
				toastStore.error('Add at least one item to the request basket.');
				return;
			}
			confidentialStep = 3;
		}
	}

	async function submitConfidentialRequest() {
		let name = '';
		let aid = '';

		if (isCustomAdmin) {
			if (!customAdminName.trim()) {
				toastStore.error('Requester name is required.');
				return;
			}
			name = customAdminName;
			aid = 'guest-admin';
		} else {
			if (!selectedAdmin) {
				toastStore.error('Please select an administrator.');
				return;
			}
			name = `${selectedAdmin.firstName} ${selectedAdmin.lastName}`;
			aid = selectedAdmin.id;
		}

		if (!confidentialPurpose.trim()) {
			toastStore.error('Please specify a secure purpose.');
			return;
		}

		if (confidentialCart.length === 0) {
			toastStore.error('Please add at least one item.');
			return;
		}

		if (!confidentialReturnDate) {
			toastStore.error('Please specify a return deadline.');
			return;
		}

		if (confidentialReturnDate < todayDateStr) {
			toastStore.error('Return deadline cannot be in the past.');
			return;
		}

		if (confidentialReturnDate > maxReturnDateStr) {
			toastStore.error(
				`Return deadline exceeds maximum allowed borrowing duration of ${maxAllowedDays} days.`
			);
			return;
		}

		const newRequest: ConfidentialRequest = {
			id: 'CR-' + Math.random().toString(36).substring(2, 8).toUpperCase(),
			requesterName: name,
			requesterId: aid,
			purpose: confidentialPurpose,
			priority: requestPriority,
			confidentialityLevel,
			borrowDate: new Date().toISOString(),
			returnDate: endOfDay(confidentialReturnDate),
			items: confidentialCart.map((i) => ({
				itemId: i.id,
				name: i.name,
				quantity: i.selectedQty
			})),
			status: 'preparing'
		};

		confidentialRequests = [newRequest, ...confidentialRequests];
		saveConfidential();
		toastStore.success('Confidential request recorded successfully.');
		closeConfidentialModal();
	}

	function closeConfidentialModal() {
		showConfidentialModal = false;
		selectedAdmin = null;
		isCustomAdmin = false;
		customAdminName = '';
		adminSearchVal = '';
		confidentialPurpose = '';
		confidentialReturnDate = '';
		confidentialCart = [];
		confidentialStep = 1;
		itemSearchQuery = '';
		confidentialCategoryFilter = 'all';
		confidentialSortBy = 'name';
	}

	// Transition state machine for Confidential Requests
	async function transitionConfidential(
		req: ConfidentialRequest,
		newStatus: 'prepared' | 'dispatched' | 'resolved'
	) {
		const actionLabels = {
			prepared: 'Mark Items as Prepared',
			dispatched: 'Dispatch/Release Equipment',
			resolved: 'Mark Items as Returned/Resolved'
		};

		const confirmMsg = {
			prepared: 'Confirm that you have retrieved and packaged all requested assets?',
			dispatched:
				'Confirm release? This immediately takes these pieces off the available count.',
			resolved:
				'Confirm return? This immediately puts these pieces back on the available count.'
		};

		const ok = await confirmStore.confirm({
			title: actionLabels[newStatus],
			message: confirmMsg[newStatus],
			type: 'info',
			confirmText: 'Proceed',
			cancelText: 'Cancel'
		});

		if (!ok) return;

		try {
			if (newStatus === 'dispatched') {
				// Deduct stock
				for (const item of req.items) {
					await inventoryItemsAPI.adjust(
						item.itemId,
						-item.quantity,
						`Confidential release: Req ${req.id}`,
						'confidential_out',
						req.id
					);
				}
			} else if (newStatus === 'resolved') {
				// Restore stock
				for (const item of req.items) {
					await inventoryItemsAPI.adjust(
						item.itemId,
						item.quantity,
						`Confidential return: Req ${req.id}`,
						'confidential_return',
						req.id
					);
				}
			}

			// Update state
			confidentialRequests = confidentialRequests.map((c) => {
				if (c.id === req.id) {
					return {
						...c,
						status: newStatus,
						dispatchedAt: newStatus === 'dispatched' ? new Date().toISOString() : c.dispatchedAt,
						resolvedAt: newStatus === 'resolved' ? new Date().toISOString() : c.resolvedAt
					};
				}
				return c;
			});
			saveConfidential();

			// Refresh active inventory list
			inventoryItems = await loadAllEquipment();

			toastStore.success(`Request status updated to: ${newStatus.toUpperCase()}`);
		} catch (err) {
			console.error(err);
			toastStore.error('Failed to execute state change for this confidential request.');
		}
	}

	// ─── REDESIGN SCREEN HELPERS ─────────────────────────────────────────────
	const donationCategoryNames = $derived([...new Set([...categoriesList.map((c) => c.name), 'Kitchen Equipment', 'Kitchen Appliances', 'Utensils', 'Bakeware', 'Cookware', 'Glassware', 'Tableware', 'General'])]);
	type WalkState = 'overdue' | 'borrowed' | 'returned' | 'issues' | 'resolved';
	const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
	function walkInState(tx: WalkInTransaction): WalkState {
		if (tx.status === 'borrowed') return new Date(tx.returnDate) < new Date() ? 'overdue' : 'borrowed';
		if (tx.status === 'resolved') return 'resolved';
		return tx.status === 'returned' ? 'returned' : 'issues';
	}
	function walkInLate(tx: WalkInTransaction): number {
		if (walkInState(tx) !== 'overdue') return 0;
		const due = new Date(tx.returnDate); due.setHours(0, 0, 0, 0);
		return Math.max(1, Math.round((startOfToday().getTime() - due.getTime()) / 86_400_000));
	}
	const walkInOverdue = $derived(walkIns.filter((w) => walkInState(w) === 'overdue').length);
	const WALK_TEXT: Record<WalkState, string> = { overdue: 'Overdue', borrowed: 'Borrowed', returned: 'Returned', issues: 'Missing or damaged', resolved: 'Resolved' };
	const WALK_TONE: Record<WalkState, string> = { overdue: 't-red', borrowed: 't-violet', returned: 't-green', issues: 't-rose', resolved: 't-green' };
	const WALK_PANEL: Record<WalkState, 'red' | 'violet' | 'green' | 'amber'> = { overdue: 'red', borrowed: 'violet', returned: 'green', issues: 'amber', resolved: 'green' };
	const INSP_TEXT = { good: 'Good', damaged: 'Damaged', missing: 'Missing' } as const;
	const INSP_TONE = { good: 't-green', damaged: 't-amber', missing: 't-red' } as const;
	const CONF_TEXT: Record<ConfidentialRequest['status'], string> = { preparing: 'Preparing', prepared: 'Ready', dispatched: 'Dispatched', resolved: 'Resolved' };
	const CONF_TONE: Record<ConfidentialRequest['status'], string> = { preparing: 't-blue', prepared: 't-indigo', dispatched: 't-violet', resolved: 't-green' };
	const CONF_NEXT: Record<ConfidentialRequest['status'], { label: string; to: 'prepared' | 'dispatched' | 'resolved' } | null> = {
		preparing: { label: 'Mark ready', to: 'prepared' },
		prepared: { label: 'Release', to: 'dispatched' },
		dispatched: { label: 'Confirm return', to: 'resolved' },
		resolved: null
	};
	const PRIORITY_TONE: Record<ConfidentialRequest['priority'], string> = { Critical: 't-red', High: 't-orange', Medium: 't-blue', Low: 't-gray' };
	const initials = (name: string) => { const p = (name || '').trim().split(/\s+/).filter(Boolean); return p.length ? (p.length === 1 ? p[0].slice(0, 2) : p[0][0] + p[p.length - 1][0]).toUpperCase() : '?'; };
	function whoLine(tx: WalkInTransaction): string {
		if (!isRegisteredBorrower(tx)) return 'Guest';
		const no = (tx.email || '').split('@')[0];
		return [/^\d+$/.test(no) ? no : tx.email, hasClass(tx) ? tx.classCode : ''].filter(Boolean).join(' · ');
	}
	const donRef = (d: DonationResponse) => d.receiptNumber || d.deed?.reference || `DON-${d.id.slice(0, 6).toUpperCase()}`;
	const donInventory = (d: DonationResponse) =>
		d.receiptOnly ? { text: 'Receipt only', tone: 't-gray' } : d.inventoryAction === 'add_to_existing' ? { text: 'Added to the inventory', tone: 't-green' } : { text: 'New equipment', tone: 't-blue' };
	function pageList(cur: number, n: number): number[] {
		const out: number[] = [];
		for (let p = 1; p <= n; p++) {
			if (n > 7 && p > 2 && p < n - 1 && Math.abs(p - cur) > 1) { if (p === 3 || p === n - 2) out.push(0); continue; }
			out.push(p);
		}
		return out;
	}
</script>

<!-- ── Redesign screen (preview PAGES.walkins) ─────────────────────────── -->
{#snippet eqPhoto(pic: string | null | undefined, size = 32, id: string | number | null = null)}
	{#if id !== null && id !== ''}
		<button type="button" class="eph" style="--s:{size}px;cursor:pointer" aria-label="See the equipment details" onclick={(e) => { e.stopPropagation(); openEquipment(id); }}>{#if pic}<img src={sizedItemImage(pic, size * 2)} alt="" loading="lazy" onerror={() => (brokenPictures = { ...brokenPictures, [pic]: true })} />{:else}<ItemImagePlaceholder size="sm" />{/if}</button>
	{:else}
		<span class="eph" style="--s:{size}px">{#if pic}<img src={sizedItemImage(pic, size * 2)} alt="" loading="lazy" onerror={() => (brokenPictures = { ...brokenPictures, [pic]: true })} />{:else}<ItemImagePlaceholder size="sm" />{/if}</span>
	{/if}
{/snippet}

{#snippet pager(page: number, pages: number, total: number, shown: number, onChange: (p: number) => void)}
	<div class="foot">
		<span>Showing {total ? (page - 1) * PAGE_SIZE + 1 : 0}–{(page - 1) * PAGE_SIZE + shown} of {total} · click a row for the full details</span>
		{#if pages > 1}
			<span class="pages">
				<button type="button" disabled={page < 2} aria-label="Previous page" onclick={() => onChange(page - 1)}><ChevronLeft size={14} /></button>
				{#each pageList(page, pages) as p, k (k)}
					{#if p === 0}<span class="gap">…</span>{:else}<button type="button" class={p === page ? 'on' : ''} onclick={() => onChange(p)}>{p}</button>{/if}
				{/each}
				<button type="button" disabled={page >= pages} aria-label="Next page" onclick={() => onChange(page + 1)}><ChevronRight size={14} /></button>
			</span>
		{/if}
	</div>
{/snippet}

<svelte:head><title>Walk-ins - {roleLabel}</title></svelte:head>

<div class="rd w-full min-w-0">
	<div class="top">
		<div>
			<h1 data-tour="{role}-transactions-header">Walk-ins</h1>
			<p class="sub">Desk walk-ins, confidential admin requests and equipment donations, in one place.</p>
		</div>
		<div class="acts">
			{#if activeTab === 'walk-in'}
				<button type="button" class="btn" title="Download the list as a spreadsheet" onclick={exportWalkIns}><Download size={16} />Export</button>
			{/if}
			{#if activeTab === 'walk-in'}
				{#if canWalkIn}
					<button type="button" class="btn primary" onclick={() => (showWalkInModal = true)}><Plus size={16} />Process walk-in</button>
				{/if}
			{:else if activeTab === 'confidential'}
				{#if canConfidential}
					<button type="button" class="btn primary" onclick={() => (showConfidentialModal = true)}><Plus size={16} />Log confidential request</button>
				{/if}
			{:else if canDonate}
				<button type="button" class="btn" onclick={() => (showDonationImport = true)}><Upload size={16} />Import donations</button>
				<button type="button" class="btn" onclick={() => (showDonationModal = true)}><Plus size={16} />Log one donation</button>
				<button type="button" class="btn primary" onclick={() => (showDeedModal = true)}><FileText size={16} />Log deed of donation</button>
			{/if}
		</div>
	</div>

	<div class="mbar" style="grid-template-columns:repeat(3,minmax(0,1fr))" data-tour="{role}-transactions-stats">
		<button type="button" class="stat" onclick={() => ((activeTab = 'walk-in'), (walkInStatusFilter = 'all'))}><p class="ml">Total walk-ins</p><p class="mv">{showWalkInSkeleton ? '—' : walkInStats.total}</p><p class="mh">all time</p></button>
		<button type="button" class="stat" onclick={() => ((activeTab = 'walk-in'), (walkInStatusFilter = 'borrowed'))}><p class="ml"><span class="dot d-amber"></span>Active walk-in borrows</p><p class="mv">{showWalkInSkeleton ? '—' : walkInStats.active}</p><p class="mh {walkInOverdue ? 'c-red' : ''}">{walkInOverdue ? `${walkInOverdue} overdue` : 'none overdue'}</p></button>
		<button type="button" class="stat" onclick={() => (activeTab = 'confidential')}><p class="ml">Confidential admin orders</p><p class="mv">{confidentialStats.pending + confidentialStats.active}</p><p class="mh">open</p></button>
	</div>

	<div class="tabs" role="tablist" aria-label="Walk-in tabs" data-tour="{role}-transactions-tabs">
		<button type="button" role="tab" class={activeTab === 'walk-in' ? 'on' : ''} aria-selected={activeTab === 'walk-in'} onclick={() => (activeTab = 'walk-in')}>Walk-in transactions<span class="n">{walkIns.length}</span></button>
		<button type="button" role="tab" class={activeTab === 'confidential' ? 'on' : ''} aria-selected={activeTab === 'confidential'} onclick={() => (activeTab = 'confidential')}>Confidential admin requests<span class="n">{confidentialRequests.length}</span></button>
		<button type="button" role="tab" class={activeTab === 'donations' ? 'on' : ''} aria-selected={activeTab === 'donations'} onclick={() => { activeTab = 'donations'; void fetchDonations(); }}>Equipment donations<span class="n">{showDonationSkeleton ? '…' : donations.length}</span></button>
	</div>

	{#if activeTab === 'walk-in'}
		<div class="tools">
			<label class="search"><Search size={16} /><input type="search" bind:value={walkInSearchQuery} placeholder="Search by name, student number or equipment" aria-label="Search walk-ins" /></label>
			<select bind:value={walkInPersonFilter} aria-label="Who">
				<option value="">All people</option>
				{#each walkInPeople as person (person.id)}<option value={person.id}>{person.name}</option>{/each}
			</select>
			<select bind:value={walkInStatusFilter} aria-label="Status">
				<option value="all">All transactions</option>
				<option value="borrowed">Borrowed (out)</option>
				<option value="returned">Returned (cleared)</option>
				<option value="missing">Issues (missing or damaged)</option>
				<option value="resolved">Resolved (all replaced)</option>
			</select>
		</div>
		{#if showWalkInSkeleton}
			<div class="tw"><p class="empty">Loading the walk-ins…</p></div>
		{:else if !displayWalkIns.length}
			<div class="tw"><p class="empty">{walkIns.length ? 'Nothing matches the search or filters.' : 'No walk-in transactions yet. Use Process walk-in to lend equipment at the desk.'}</p></div>
		{:else}
			<div class="tw">
				<table>
					<colgroup><col style="width:18%" /><col style="width:36%" /><col style="width:20%" /><col style="width:14%" />{#if canWalkIn}<col style="width:130px" />{/if}<col style="width:36px" /></colgroup>
					<thead><tr><th>Walk-in</th><th>Borrower</th><th>Due back</th><th>Status</th>{#if canWalkIn}<th></th>{/if}<th></th></tr></thead>
					<tbody>
						{#each pagedWalkIns as tx (tx.id)}
							{@const st = walkInState(tx)}
							{@const late = walkInLate(tx)}
							<tr class="r {st === 'overdue' ? 'tone-red' : ''}" tabindex="0" onclick={() => (detailWalkInId = tx.id)} onkeydown={(e) => rowKeydown(e, () => (detailWalkInId = tx.id))}>
								<td data-l="Walk-in"><span class="mono">{tx.id}</span><span class="s">{fmtDate(tx.borrowDate)} · {fmtTime(tx.borrowDate)}</span></td>
								<td data-l="Borrower"><div class="who"><PersonAvatar name={tx.studentName} photoUrl={tx.studentPhotoUrl} size={32} personId={tx.studentUserId} /><div><span class="b">{#if tx.studentUserId}<RecordLink kind="person" id={tx.studentUserId} label="See {tx.studentName}'s details">{tx.studentName}</RecordLink>{:else}{tx.studentName}{/if}</span><span class="s">{whoLine(tx)}</span></div></div></td>
								<td data-l="Due back">{fmtDate(tx.returnDate)}{#if late}<span class="s c-red b">{late} {late === 1 ? 'day' : 'days'} overdue</span>{:else}<span class="s">{tx.items.length} equipment · {tx.items.reduce((a, i) => a + i.quantity, 0)} pieces</span>{/if}</td>
								<td data-l="Status"><span class="badge {WALK_TONE[st]}">{WALK_TEXT[st]}</span></td>
								{#if canWalkIn}<td class="rowact">{#if tx.status === 'borrowed'}<button type="button" class="btn sm {st === 'overdue' ? 'primary' : ''}" onclick={(e) => { e.stopPropagation(); openReturnModal(tx); }}>Return</button>{/if}</td>{/if}
								<td class="chev"><ChevronRight size={16} /></td>
							</tr>
						{/each}
					</tbody>
				</table>
				{@render pager(walkInPage, walkInPages, displayWalkIns.length, pagedWalkIns.length, (p) => (walkInPage = p))}
			</div>
		{/if}
	{:else if activeTab === 'confidential'}
		<div class="tools">
			<label class="search"><Search size={16} /><input type="search" bind:value={confidentialSearchQuery} placeholder="Search requester or purpose" aria-label="Search confidential requests" /></label>
			<select bind:value={confidentialStatusFilter} aria-label="Status">
				<option value="all">All statuses</option>
				<option value="preparing">Preparing</option>
				<option value="dispatched">Dispatched</option>
				<option value="resolved">Resolved</option>
			</select>
		</div>
		{#if !displayConfidentialRequests.length}
			<div class="tw"><p class="empty">{confidentialRequests.length ? 'Nothing matches the search or filters.' : 'No confidential requests.'}</p></div>
		{:else}
			<div class="tw">
				<table>
					<colgroup><col style="width:32%" /><col style="width:30%" /><col style="width:14%" /><col style="width:14%" />{#if canConfidential}<col style="width:150px" />{/if}<col style="width:36px" /></colgroup>
					<thead><tr><th>Requester</th><th>Purpose</th><th>Priority</th><th>Status</th>{#if canConfidential}<th></th>{/if}<th></th></tr></thead>
					<tbody>
						{#each pagedConfidential as req (req.id)}
							<tr class="r" tabindex="0" onclick={() => (detailConfidentialId = req.id)} onkeydown={(e) => rowKeydown(e, () => (detailConfidentialId = req.id))}>
								<td data-l="Requester"><div class="who"><span class="av sm">{initials(req.requesterName)}</span><div><span class="b">{req.requesterName}</span><span class="s">{req.confidentialityLevel} · <span class="mono">{req.id}</span></span></div></div></td>
								<td data-l="Purpose"><span class="b">{req.purpose}</span><span class="s">Due {fmtDate(req.returnDate)}</span></td>
								<td data-l="Priority"><span class="badge {PRIORITY_TONE[req.priority]}">{req.priority}</span></td>
								<td data-l="Status"><span class="badge {CONF_TONE[req.status]}">{CONF_TEXT[req.status]}</span></td>
								{#if canConfidential}<td class="rowact">{#if CONF_NEXT[req.status]}<button type="button" class="btn sm" onclick={(e) => { e.stopPropagation(); void transitionConfidential(req, CONF_NEXT[req.status]!.to); }}>{CONF_NEXT[req.status]!.label}</button>{/if}</td>{/if}
								<td class="chev"><ChevronRight size={16} /></td>
							</tr>
						{/each}
					</tbody>
				</table>
				{@render pager(confidentialPage, confidentialPages, displayConfidentialRequests.length, pagedConfidential.length, (p) => (confidentialPage = p))}
			</div>
		{/if}
	{:else}
		<div class="tools">
			<label class="search"><Search size={16} /><input type="search" bind:value={donationSearchQuery} placeholder="Search donor, equipment or purpose" aria-label="Search donations" /></label>
		</div>
		{#if showDonationSkeleton}
			<div class="tw"><p class="empty">Loading the donations…</p></div>
		{:else if !filteredDonations.length}
			<div class="tw"><p class="empty">{donations.length ? 'Nothing matches the search.' : 'No donations recorded yet.'}</p></div>
		{:else}
			<div class="tw">
				<table>
					<colgroup><col style="width:32%" /><col style="width:28%" /><col style="width:14%" /><col style="width:22%" /><col style="width:36px" /></colgroup>
					<thead><tr><th>Equipment</th><th>Donor</th><th>Quantity</th><th>Inventory</th><th></th></tr></thead>
					<tbody>
						{#each pagedDonations as d (d.id)}
							{@const inv = donInventory(d)}
							<tr class="r" tabindex="0" onclick={() => (detailDonationId = d.id)} onkeydown={(e) => rowKeydown(e, () => (detailDonationId = d.id))}>
								<td data-l="Equipment"><div class="who">{@render eqPhoto(pictureFor(d.inventoryItemId ?? '', d.picture), 36, d.inventoryItemId ?? null)}<div><span class="b">{d.itemName}</span><span class="s mono">{donRef(d)}</span></div></div></td>
								<td data-l="Donor"><span class="b">{d.donorName}</span><span class="s">{fmtDate(d.date || d.createdAt)}</span></td>
								<td data-l="Quantity">{d.quantity} {d.unit || 'pcs'}</td>
								<td data-l="Inventory"><span class="badge {inv.tone}">{inv.text}</span></td>
								<td class="chev"><ChevronRight size={16} /></td>
							</tr>
						{/each}
					</tbody>
				</table>
				{@render pager(donationPage, donationPages, filteredDonations.length, pagedDonations.length, (p) => (donationPage = p))}
			</div>
		{/if}
	{/if}
</div>

<!-- ─── FORMS (preview MODALS.walkin / confidential / donationlog) ─────────── -->
{#snippet picker(
	list: InventoryItem[],
	cart: WalkInItem[],
	onAdd: (item: InventoryItem) => void,
	onRemove: (id: string) => void,
	category: string,
	setCategory: (v: string) => void,
	sortBy: string,
	setSort: (v: 'name' | 'category' | 'availability') => void
)}
	<div class="tools duo" style="grid-column:1/-1;margin:0">
		<label class="search"><Search size={16} /><input type="search" bind:value={itemSearchQuery} placeholder="Search equipment by name, category or specification" aria-label="Search equipment" /></label>
		<select value={category} onchange={(e) => setCategory((e.target as HTMLSelectElement).value)} aria-label="Category">
			<option value="all">All categories</option>
			{#each walkInCategories as cat (cat)}<option value={cat}>{cat}</option>{/each}
		</select>
		<select value={sortBy} onchange={(e) => setSort((e.target as HTMLSelectElement).value as 'name' | 'category' | 'availability')} aria-label="Sort">
			<option value="name">Name (A–Z)</option>
			<option value="category">Category</option>
			<option value="availability">Most available</option>
		</select>
	</div>
	<div class="pickgrid" style="grid-column:1/-1">
		<div class="picklist">
			{#if !list.length}
				<p class="empty">No equipment found. Try another search or category.</p>
			{:else}
				{#each list as item (item.id)}
					{@const avail = walkInAvailable(item)}
					{@const inCart = cart.find((c) => c.id === item.id)}
					<button type="button" class="pickrow" class:on={!!inCart} onclick={() => onAdd(item)}>
						{@render eqPhoto(item.picture, 36)}
						<div style="min-width:0;flex:1"><b>{item.name}</b><small>{sizeAndCategory(item.specification, item.category)}{inCart ? ` · ${inCart.selectedQty} picked` : ''}</small></div>
						<span class="badge {avail > 5 ? 't-green' : avail > 0 ? 't-amber' : 't-red'}">{avail} available</span>
						<Plus size={16} />
					</button>
				{/each}
			{/if}
		</div>
		<div class="basket">
			<p class="ml">Picked equipment · {cart.length}</p>
			{#if !cart.length}
				<p class="pnote">Nothing picked yet. Click equipment on the left to add it.</p>
			{:else}
				{#each cart as ci (ci.id)}
					<div class="bline">
						<div style="min-width:0;flex:1"><b>{ci.name}</b><small>{[inventoryItems.find((i) => i.id === ci.id)?.specification, `${ci.quantity} available`].filter(Boolean).join(' · ')}</small></div>
						<span class="stepq">
							<button type="button" disabled={ci.selectedQty <= 1} aria-label="One less" onclick={() => (ci.selectedQty -= 1)}><Minus size={13} /></button>
							<b>{ci.selectedQty}</b>
							<button type="button" disabled={ci.selectedQty >= ci.quantity} aria-label="One more" onclick={() => (ci.selectedQty += 1)}><Plus size={13} /></button>
						</span>
						<button type="button" class="ib" aria-label="Remove {ci.name}" onclick={() => onRemove(ci.id)}><Trash2 size={14} /></button>
					</div>
				{/each}
			{/if}
		</div>
	</div>
{/snippet}

{#snippet reviewLines(cart: WalkInItem[])}
	<ul class="plines" style="grid-column:1/-1">
		{#each cart as ci (ci.id)}
			<li><span class="eqi">{@render eqPhoto(pictureFor(ci.id), 32, ci.id)}<span class="eqt"><span class="eqn"><RecordLink kind="equipment" id={ci.id} label="See the details of {ci.name}">{ci.name}</RecordLink></span><small>{sizeAndCategory(inventoryItems.find((i) => i.id === ci.id)?.specification, ci.category)}</small></span></span><b>×{ci.selectedQty}</b></li>
		{/each}
	</ul>
{/snippet}

<!-- Walk-in checkout -->
{#if showWalkInModal}
	<Dialog open size="wide" title="Process walk-in" subtitle="Lend equipment at the desk. It skips instructor approval, so the equipment leaves right away." tone="pink" steps={['Borrower', 'Equipment', 'Review']} step={walkInStep - 1} onclose={closeWalkInModal}>
		{#snippet icon()}<ArrowLeftRight size={22} />{/snippet}
		{#if walkInStep === 1}
			<div class="fld full"><span>Borrower</span>
				<div class="seg3">
					<button type="button" class={!isCustomBorrower ? 'on' : ''} onclick={() => (isCustomBorrower = false)}>Student in the list</button>
					<button type="button" class={isCustomBorrower ? 'on' : ''} onclick={() => (isCustomBorrower = true)}>Guest</button>
				</div>
			</div>
			{#if !isCustomBorrower}
				<div class="fld full"><span>Find the student <em>*</em></span>
					<div class="combo">
						<label class="search"><Search size={16} /><input type="search" placeholder="Name, email or student number" bind:value={studentSearchVal} onfocus={() => (showStudentDropdown = true)} aria-label="Find the student" /></label>
						{#if showStudentDropdown && filteredStudents.length > 0}
							<div class="combo-list">
								{#each filteredStudents.slice(0, 50) as student (student.id)}
									<button type="button" class="pickrow" onclick={() => handleStudentSelect(student)}><span class="av sm">{initials(`${student.firstName} ${student.lastName}`)}</span><div><b>{student.firstName} {student.lastName}</b><small>{student.studentNumber ? `${student.studentNumber} · ` : ''}{student.email}</small></div></button>
								{/each}
								{#if filteredStudents.length > 50}<p class="pnote" style="margin:8px 10px">{filteredStudents.length - 50} more. Type a name or student number to find them.</p>{/if}
							</div>
						{/if}
					</div>
					{#if selectedStudent}<small class="c-green">Selected: {selectedStudent.firstName} {selectedStudent.lastName}</small>{/if}
				</div>
				<label class="fld"><span>Class or subject code <em>*</em></span>
					<select bind:value={selectedClassCode}>
						<option value="">Choose the class</option>
						{#each classCodesList as cc (cc.id)}<option value={cc.code}>{cc.code} · {cc.courseName} ({cc.section})</option>{/each}
					</select>
				</label>
			{:else}
				<label class="fld"><span>Full name <em>*</em></span><input type="text" bind:value={customStudentName} placeholder="Juan Dela Cruz" /></label>
				<label class="fld"><span>Email <em>*</em></span><input type="email" bind:value={customStudentEmail} placeholder="juan@school.edu" /></label>
			{/if}
			<label class="fld"><span>Where it will be used</span>
				<select bind:value={usageLocation}>
					<option value="school">Inside the school or lab</option>
					<option value="outdoor">Outside or at home</option>
				</select>
			</label>
			<label class="fld"><span>Return by <em>*</em></span><input type="date" bind:value={returnDate} min={todayDateStr} max={maxReturnDateStr} /><small>At most {maxAllowedDays} days from today.</small></label>
			<label class="fld full"><span>Purpose</span><input type="text" bind:value={purpose} placeholder="e.g. Makeup laboratory session" /></label>
		{:else if walkInStep === 2}
			{@render picker(walkInEquipmentList, walkInCart, addToWalkInCart, removeFromWalkInCart, walkInCategoryFilter, (v) => (walkInCategoryFilter = v), walkInSortBy, (v) => (walkInSortBy = v))}
		{:else}
			<div class="kv" style="grid-column:1/-1">
				<div><span>Borrower</span>{isCustomBorrower ? `${customStudentName || '—'} (guest)` : selectedStudent ? `${selectedStudent.firstName} ${selectedStudent.lastName}` : '—'}</div>
				<div><span>{isCustomBorrower ? 'Email' : 'Class'}</span>{isCustomBorrower ? customStudentEmail || '—' : selectedClassCode || '—'}</div>
				<div><span>Return by</span>{returnDate ? fmtDate(returnDate) : '—'}</div>
				<div><span>Pieces</span>{walkInCart.reduce((s, i) => s + i.selectedQty, 0)}</div>
			</div>
			{@render reviewLines(walkInCart)}
			{#if purpose.trim()}<p class="pnote" style="grid-column:1/-1;margin:0"><b>Purpose:</b> {purpose}</p>{/if}
			<ul class="mnext" style="grid-column:1/-1">
				<li><TriangleAlert size={15} />The equipment leaves right away and comes off the available count</li>
				<li><Check size={15} />Check the borrower's ID before handing it over</li>
			</ul>
		{/if}
		{#snippet footer()}
			<button type="button" class="btn" onclick={() => (walkInStep === 1 ? closeWalkInModal() : (walkInStep -= 1))}>{walkInStep === 1 ? 'Cancel' : 'Back'}</button>
			{#if walkInStep < 3}
				<button type="button" class="btn primary" onclick={goNextWalkInStep}>{walkInStep === 1 ? 'Next: equipment' : 'Next: review'}</button>
			{:else}
				<button type="button" class="btn primary" onclick={submitWalkInCheckout}><Check size={15} />Lend now</button>
			{/if}
		{/snippet}
	</Dialog>
{/if}

<!-- Confidential request -->
{#if showConfidentialModal}
	<Dialog open size="wide" title="Log confidential request" subtitle="For admin or faculty orders that should stay out of the other lists." tone="violet" steps={['Requester', 'Equipment', 'Review']} step={confidentialStep - 1} onclose={closeConfidentialModal}>
		{#snippet icon()}<ShieldAlert size={22} />{/snippet}
		{#if confidentialStep === 1}
			<div class="fld full"><span>Requester</span>
				<div class="seg3">
					<button type="button" class={!isCustomAdmin ? 'on' : ''} onclick={() => (isCustomAdmin = false)}>Admin or faculty</button>
					<button type="button" class={isCustomAdmin ? 'on' : ''} onclick={() => (isCustomAdmin = true)}>Other staff</button>
				</div>
			</div>
			{#if !isCustomAdmin}
				<div class="fld full"><span>Find the requester <em>*</em></span>
					<div class="combo">
						<label class="search"><Search size={16} /><input type="search" placeholder="Name or email" bind:value={adminSearchVal} onfocus={() => (showAdminDropdown = true)} aria-label="Find the requester" /></label>
						{#if showAdminDropdown && filteredAdmins.length > 0}
							<div class="combo-list">
								{#each filteredAdmins as admin (admin.id)}
									<button type="button" class="pickrow" onclick={() => handleAdminSelect(admin)}><span class="av sm">{initials(`${admin.firstName} ${admin.lastName}`)}</span><div><b>{admin.firstName} {admin.lastName}</b><small>{admin.email} · {admin.role}</small></div></button>
								{/each}
							</div>
						{/if}
					</div>
					{#if selectedAdmin}<small class="c-green">Selected: {selectedAdmin.firstName} {selectedAdmin.lastName}</small>{/if}
				</div>
			{:else}
				<label class="fld full"><span>Requester's full name <em>*</em></span><input type="text" bind:value={customAdminName} placeholder="e.g. Dean Reyes" /></label>
			{/if}
			<label class="fld"><span>Priority</span>
				<select bind:value={requestPriority}><option value="Low">Low</option><option value="Medium">Medium</option><option value="High">High</option><option value="Critical">Critical</option></select>
			</label>
			<label class="fld"><span>Classification</span>
				<select bind:value={confidentialityLevel}><option value="Confidential">Confidential</option><option value="Strictly Confidential">Strictly confidential (VIP or audits)</option></select>
			</label>
			<label class="fld"><span>Return by <em>*</em></span><input type="date" bind:value={confidentialReturnDate} min={todayDateStr} max={maxReturnDateStr} /></label>
			<label class="fld"><span>Purpose <em>*</em></span><input type="text" bind:value={confidentialPurpose} placeholder="Kept in the secure log" /></label>
		{:else if confidentialStep === 2}
			{@render picker(confidentialEquipmentList, confidentialCart, addToConfidentialCart, removeFromConfidentialCart, confidentialCategoryFilter, (v) => (confidentialCategoryFilter = v), confidentialSortBy, (v) => (confidentialSortBy = v))}
		{:else}
			<div class="kv" style="grid-column:1/-1">
				<div><span>Requester</span>{isCustomAdmin ? customAdminName || '—' : selectedAdmin ? `${selectedAdmin.firstName} ${selectedAdmin.lastName}` : '—'}</div>
				<div><span>Priority</span>{requestPriority}</div>
				<div><span>Classification</span>{confidentialityLevel}</div>
				<div><span>Return by</span>{confidentialReturnDate ? fmtDate(confidentialReturnDate) : '—'}</div>
			</div>
			{@render reviewLines(confidentialCart)}
			<p class="pnote" style="grid-column:1/-1;margin:0"><b>Purpose:</b> {confidentialPurpose || '—'}</p>
			<ul class="mnext" style="grid-column:1/-1">
				<li><Check size={15} />Starts as Preparing; nothing leaves the shelf until you press Release</li>
			</ul>
		{/if}
		{#snippet footer()}
			<button type="button" class="btn" onclick={() => (confidentialStep === 1 ? closeConfidentialModal() : (confidentialStep -= 1))}>{confidentialStep === 1 ? 'Cancel' : 'Back'}</button>
			{#if confidentialStep < 3}
				<button type="button" class="btn primary" onclick={goNextConfidentialStep}>{confidentialStep === 1 ? 'Next: equipment' : 'Next: review'}</button>
			{:else}
				<button type="button" class="btn primary" onclick={submitConfidentialRequest}><Check size={15} />Log request</button>
			{/if}
		{/snippet}
	</Dialog>
{/if}

<!-- One donation -->
{#if showDonationModal}
	<Dialog open size="wide" title="Log donated equipment" subtitle="Donations are added to the inventory right away." tone="green" steps={['Donor', 'Equipment', 'Review']} step={donationStep - 1} busy={isSubmittingDonation} onclose={closeDonationModal}>
		{#snippet icon()}<Gift size={22} />{/snippet}
		{#if donationStep === 1}
			<label class="fld"><span>Donor name <em>*</em></span><input type="text" bind:value={donorName} placeholder="Person or organization" /></label>
			<label class="fld"><span>Date received <em>*</em></span><input type="date" bind:value={donationDate} /></label>
			<label class="fld full"><span>Purpose <em>*</em></span><input type="text" bind:value={donationPurpose} placeholder="e.g. Equipment donation to CHTM laboratory" /></label>
			<label class="fld full"><span>Notes</span><textarea rows="2" bind:value={donationNotes} placeholder="Optional"></textarea></label>
		{:else if donationStep === 2}
			<div class="fld full"><span>What was donated</span>
				<div class="seg3">
					<button type="button" class={donationAction === 'new_item' ? 'on' : ''} onclick={() => (donationAction = 'new_item')}>New equipment</button>
					<button type="button" class={donationAction === 'add_to_existing' ? 'on' : ''} onclick={() => (donationAction = 'add_to_existing')}>More of existing equipment</button>
				</div>
				<small>{donationAction === 'new_item' ? 'Creates new equipment in the inventory.' : 'Adds the pieces to equipment already in the inventory.'}</small>
			</div>
			{#if donationAction === 'new_item'}
				<label class="fld"><span>Equipment name <em>*</em></span><input type="text" bind:value={newItemName} placeholder="e.g. Cooking pot, ladle set" /></label>
				<label class="fld"><span>Category <em>*</em></span>
					<select bind:value={newItemCategory}>
						<option value="">Choose a category</option>
						{#each donationCategoryNames as name (name)}<option value={name}>{name}</option>{/each}
					</select>
				</label>
				<label class="fld"><span>Specification</span><input type="text" bind:value={newItemSpecification} placeholder="e.g. Stainless steel, 5 L" /></label>
				<label class="fld"><span>Tools or equipment</span><input type="text" bind:value={newItemToolsEquipment} placeholder="e.g. Kitchen equipment" /></label>
				<div class="fld full"><span>Photo</span>
					{#if newItemPicture}
						<div class="pickrow" style="cursor:default"><span class="eph" style="--s:44px"><img src={newItemPicture} alt="" /></span><div style="flex:1"><b>Photo attached</b><small>Saved with the equipment</small></div><button type="button" class="btn sm" onclick={clearDonationPhoto}><X size={14} />Remove</button></div>
					{:else}
						<label class="drop"><Upload size={18} /><b>Click to add a photo</b><small>PNG, JPG or WEBP, up to 25 MB</small><input type="file" accept="image/*" hidden onchange={handleDonationImageUpload} /></label>
					{/if}
				</div>
			{:else}
				<div class="fld full"><span>Equipment <em>*</em></span>
					{#if selectedDonationItem}
						<div class="pickrow" style="cursor:default">{@render eqPhoto(selectedDonationItem.picture, 40, selectedDonationItem.id)}<div style="flex:1"><b>{selectedDonationItem.name}</b><small>{selectedDonationItem.quantity} on the shelf now</small></div><button type="button" class="btn sm" onclick={() => (selectedDonationItem = null)}>Change</button></div>
					{:else}
						<div class="combo">
							<label class="search"><Search size={16} /><input type="search" bind:value={donationItemSearchQuery} onfocus={() => (showDonationItemDropdown = true)} placeholder="Search equipment by name" aria-label="Search equipment" /></label>
							{#if showDonationItemDropdown && filteredDonationInventory.length > 0}
								<div class="combo-list">
									{#each filteredDonationInventory.slice(0, 10) as item (item.id)}
										<button type="button" class="pickrow" onclick={() => { selectedDonationItem = item; showDonationItemDropdown = false; }}>{@render eqPhoto(item.picture, 32)}<div><b>{item.name}</b><small>{item.quantity} on the shelf</small></div></button>
									{/each}
								</div>
							{/if}
						</div>
					{/if}
				</div>
			{/if}
			<label class="fld"><span>Quantity <em>*</em></span><input type="number" min="1" bind:value={donationQuantity} /></label>
			<label class="fld"><span>Unit</span><input type="text" bind:value={donationUnit} placeholder="pcs, kg, sets" /></label>
			<label class="fld full"><span>Cost per piece (₱)</span><input type="number" min="0" bind:value={donationUnitCost} placeholder="150.00" /><small>{donationUnitCost !== null && donationUnitCost >= 0 && donationQuantity > 0 ? `Total declared value: ${peso(donationUnitCost * donationQuantity)}` : 'Optional. Used for the declared value on the deed.'}</small></label>
		{:else}
			<div class="kv" style="grid-column:1/-1">
				<div><span>Donor</span>{donorName || '—'}</div>
				<div><span>Equipment</span>{donationAction === 'new_item' ? `${newItemName || '—'} (new)` : selectedDonationItem?.name ?? '—'}</div>
				<div><span>Quantity</span>{donationQuantity} {donationUnit || 'pcs'}</div>
				<div><span>Date received</span>{donationDate ? fmtDate(donationDate) : '—'}</div>
				<div><span>Declared value</span>{donationUnitCost !== null && donationUnitCost >= 0 ? peso(donationUnitCost * donationQuantity) : '—'}</div>
				<div><span>Purpose</span>{donationPurpose || '—'}</div>
			</div>
			{#if donationNotes.trim()}<p class="pnote" style="grid-column:1/-1;margin:0"><b>Notes:</b> {donationNotes}</p>{/if}
			<ul class="mnext" style="grid-column:1/-1"><li><Check size={15} />The pieces are added to the inventory as soon as you save</li></ul>
		{/if}
		{#snippet footer()}
			<button type="button" class="btn" disabled={isSubmittingDonation} onclick={() => (donationStep === 1 ? closeDonationModal() : (donationStep -= 1))}>{donationStep === 1 ? 'Cancel' : 'Back'}</button>
			{#if donationStep < 3}
				<button type="button" class="btn primary" onclick={goNextDonationStep}>{donationStep === 1 ? 'Next: equipment' : 'Next: review'}</button>
			{:else}
				<button type="button" class="btn primary" disabled={isSubmittingDonation} onclick={handleCreateDonation}><Check size={15} />{isSubmittingDonation ? 'Saving…' : 'Save donation'}</button>
			{/if}
		{/snippet}
	</Dialog>
{/if}

<!-- ─── DETAILS PANELS (row click on any tab) ─────────────────────────────── -->
<!-- Walk-in -->
<SidePanel open={!!detailWalkIn} title={detailWalkIn?.studentName ?? ''} tone={detailWalkIn ? WALK_PANEL[walkInState(detailWalkIn)] : 'pink'} onclose={closeDetails} label="Walk-in details">
	{#snippet media()}{#if detailWalkIn}<PersonAvatar name={detailWalkIn.studentName} photoUrl={detailWalkIn.studentPhotoUrl} size={52} personId={detailWalkIn.studentUserId} />{/if}{/snippet}
	{#snippet subtitle()}{#if detailWalkIn}{whoLine(detailWalkIn)} · <span class="mono">{detailWalkIn.id}</span>{/if}{/snippet}
	{#snippet badges()}{#if detailWalkIn}<span class="badge {WALK_TONE[walkInState(detailWalkIn)]}">{WALK_TEXT[walkInState(detailWalkIn)]}</span>{/if}{/snippet}
	{#if detailWalkIn}
		{@const tx = detailWalkIn}
		{@const st = walkInState(tx)}
		{@const late = walkInLate(tx)}
		{@const units = tx.items.reduce((sum, i) => sum + i.quantity, 0)}
		<section>
			<h4>Equipment ({units} {units === 1 ? 'piece' : 'pieces'})</h4>
			<ul class="plines">
				{#each tx.items as item (item.itemId)}
					{@const insp = parseInspection(item.inspectionNotes)}
					<li>
						<span class="eqi">{@render eqPhoto(pictureFor(item.itemId, item.picture), 32, item.itemId)}<span class="eqt"><span class="eqn"><RecordLink kind="equipment" id={item.itemId} label="See the details of {item.name}">{item.name}</RecordLink></span>
							{#if insp && insp.good !== null}<small>Good {insp.good} · Damaged {insp.damaged} · Missing {insp.missing}{item.additionalReturned ? ` · +${item.additionalReturned} extra` : ''}</small>{:else if sizeAndCategory(item.specification, item.category)}<small>{sizeAndCategory(item.specification, item.category)}</small>{/if}
							{#if insp?.remarks}<small>“{insp.remarks}”</small>{/if}
							{#if item.dueDate}<small class="c-red">Replace {item.replacementQuantity ?? ''} by {fmtDate(item.dueDate)}</small>{/if}
						</span></span>
						<span style="display:flex;gap:8px;align-items:center">{#if item.inspectionStatus}<span class="badge {INSP_TONE[item.inspectionStatus]}">{INSP_TEXT[item.inspectionStatus]}</span>{/if}<b>×{item.quantity}</b></span>
					</li>
				{/each}
			</ul>
		</section>
		<section>
			<h4>Checkout</h4>
			<dl class="pfacts">
				<div><dt>Borrower</dt><dd><span class="pchip"><PersonAvatar name={tx.studentName} photoUrl={tx.studentPhotoUrl} size={22} personId={tx.studentUserId} /><span class="pct"><b>{#if tx.studentUserId}<RecordLink kind="person" id={tx.studentUserId} label="See {tx.studentName}'s details">{tx.studentName}</RecordLink>{:else}{tx.studentName}{/if}</b><small>{isRegisteredBorrower(tx) ? 'Student' : 'Guest'}</small></span></span></dd></div>
				<div><dt>Lent by</dt><dd>{staffLabel(tx.recordedBy, tx.recordedByRole) || '—'}</dd></div>
				{#if tx.returnedBy}<div><dt>Return checked by</dt><dd>{staffLabel(tx.returnedBy, tx.returnedByRole)}</dd></div>{/if}
				<div><dt>Lent on</dt><dd>{fmtDateTime(tx.borrowDate)}</dd></div>
				<div><dt>Return by</dt><dd class={late ? 'c-red' : ''}>{fmtDate(tx.returnDate)}</dd></div>
				<div><dt>Where it is used</dt><dd>{tx.usageLocation === 'outdoor' ? 'Outside the school' : 'Inside the school or lab'}</dd></div>
				<div><dt>Class</dt><dd>{hasClass(tx) ? tx.classCode : isRegisteredBorrower(tx) ? '—' : 'Guest'}</dd></div>
			</dl>
		</section>
		<section>
			<h4>Steps</h4>
			<ol class="steps">
				<li class="done"><span class="sd"></span><div><b>Lent at the desk</b><span>{staffLabel(tx.recordedBy, tx.recordedByRole)}</span><small>{fmtDateTime(tx.borrowDate)}</small></div></li>
				<li class={st === 'returned' || st === 'resolved' || st === 'issues' ? (st === 'issues' ? 'bad' : 'done') : st === 'overdue' ? 'bad' : 'todo'}><span class="sd"></span><div><b>Returned and checked</b><span class={st === 'overdue' ? 'c-red' : ''}>{st === 'overdue' ? `Not returned · ${late} ${late === 1 ? 'day' : 'days'} overdue` : st === 'borrowed' ? 'Not yet' : st === 'issues' ? 'Some equipment missing or damaged' : st === 'resolved' ? 'Missing or damaged equipment all replaced' : 'Everything back'}{tx.returnedBy ? ` · ${staffLabel(tx.returnedBy, tx.returnedByRole)}` : ''}</span>{#if tx.returnedAt}<small>{fmtDateTime(tx.returnedAt)}</small>{/if}</div></li>
			</ol>
		</section>
		{#if tx.purpose}<section><h4>Purpose</h4><p class="pnote">{tx.purpose}</p></section>{/if}
		{#if tx.notes}<section><h4>Notes</h4><p class="pnote" style="white-space:pre-line">{tx.notes}</p></section>{/if}
	{/if}
	{#snippet footer()}
		{#if detailWalkIn && canWalkIn && detailWalkIn.status === 'borrowed'}
			{@const tx = detailWalkIn}
			<button type="button" class="btn primary" onclick={() => openReturnModal(tx)}><RotateCcw size={15} />Process return</button>
		{/if}
		<button type="button" class="btn" onclick={closeDetails}>Close</button>
	{/snippet}
</SidePanel>

<!-- Confidential request -->
<SidePanel open={!!detailConfidential} title={detailConfidential?.requesterName ?? ''} tone="violet" onclose={closeDetails} label="Confidential request details">
	{#snippet media()}{#if detailConfidential}<span class="av lg">{initials(detailConfidential.requesterName)}</span>{/if}{/snippet}
	{#snippet subtitle()}{#if detailConfidential}Confidential · <span class="mono">{detailConfidential.id}</span>{/if}{/snippet}
	{#snippet badges()}{#if detailConfidential}<span class="badge {CONF_TONE[detailConfidential.status]}">{CONF_TEXT[detailConfidential.status]}</span>{/if}{/snippet}
	{#if detailConfidential}
		{@const req = detailConfidential}
		<section>
			<h4>Request</h4>
			<dl class="pfacts">
				<div><dt>Requester</dt><dd>{req.requesterName}</dd></div>
				<div><dt>Priority</dt><dd><span class="badge {PRIORITY_TONE[req.priority]}">{req.priority}</span></dd></div>
				<div><dt>Purpose</dt><dd>{req.purpose}</dd></div>
				<div><dt>Classification</dt><dd>{req.confidentialityLevel}</dd></div>
			</dl>
		</section>
		<section>
			<h4>Schedule</h4>
			<dl class="pfacts">
				<div><dt>Needed on</dt><dd>{fmtDate(req.borrowDate)}</dd></div>
				<div><dt>Return by</dt><dd>{fmtDate(req.returnDate)}</dd></div>
				<div><dt>Released</dt><dd>{req.dispatchedAt ? fmtDateTime(req.dispatchedAt) : 'Not yet'}</dd></div>
				<div><dt>Returned</dt><dd>{req.resolvedAt ? fmtDateTime(req.resolvedAt) : 'Not yet'}</dd></div>
			</dl>
		</section>
		<section>
			<h4>Equipment</h4>
			<ul class="plines">
				{#each req.items as item (item.itemId)}
					<li><span class="eqi">{@render eqPhoto(pictureFor(item.itemId), 32, item.itemId)}<span class="eqt"><span class="eqn"><RecordLink kind="equipment" id={item.itemId} label="See the details of {item.name}">{item.name}</RecordLink></span></span></span><b>×{item.quantity}</b></li>
				{/each}
			</ul>
		</section>
		{#if req.notes}<section><h4>Notes</h4><p class="pnote" style="white-space:pre-line">{req.notes}</p></section>{/if}
	{/if}
	{#snippet footer()}
		{#if detailConfidential && canConfidential && CONF_NEXT[detailConfidential.status]}
			{@const req = detailConfidential}
			<button type="button" class="btn primary" onclick={() => transitionConfidential(req, CONF_NEXT[req.status]!.to)}>{CONF_NEXT[req.status]!.label}</button>
		{/if}
		<button type="button" class="btn" onclick={closeDetails}>Close</button>
	{/snippet}
</SidePanel>

<!-- Donation -->
<SidePanel open={!!detailDonation} title={detailDonation?.itemName ?? ''} tone="green" onclose={closeDetails} label="Donation details">
	{#snippet media()}{#if detailDonation}{@render eqPhoto(pictureFor(detailDonation.inventoryItemId ?? '', detailDonation.picture), 52, detailDonation.inventoryItemId ?? null)}{/if}{/snippet}
	{#snippet subtitle()}{#if detailDonation}{detailDonation.donorName} · {fmtDate(detailDonation.date || detailDonation.createdAt)}{/if}{/snippet}
	{#snippet badges()}{#if detailDonation}{@const inv = donInventory(detailDonation)}<span class="badge {inv.tone}">{inv.text}</span>{/if}{/snippet}
	{#if detailDonation}
		{@const d = detailDonation}
		<section>
			<h4>Donation</h4>
			<dl class="pfacts">
				<div><dt>Donor</dt><dd>{d.donorName}</dd></div>
				<div><dt>Date received</dt><dd>{fmtDate(d.date || d.createdAt)}</dd></div>
				<div><dt>Quantity</dt><dd>+{d.quantity} {d.unit || (d.quantity === 1 ? 'piece' : 'pieces')}</dd></div>
				<div><dt>Receipt</dt><dd class="mono">{donRef(d)}</dd></div>
				<div><dt>Inventory</dt><dd>{d.receiptOnly ? 'Amount recorded, nothing added' : d.inventoryAction === 'add_to_existing' ? 'Added to existing equipment' : 'New equipment created'}</dd></div>
				<div><dt>Recorded by</dt><dd>{d.recordedBy || '—'}</dd></div>
				{#if d.deed}
					<div><dt>Deed</dt><dd class="mono">{d.deed.reference}</dd></div>
					<div><dt>Program</dt><dd>{d.deed.program || '—'}</dd></div>
					<div><dt>Submitted by</dt><dd>{d.deed.submitterEmail || '—'}</dd></div>
					<div><dt>OR number</dt><dd>{d.deed.orNumber || '—'}</dd></div>
				{/if}
			</dl>
		</section>
		<DonationDeedPanel donation={d} readOnly={!canDonate} onUpdated={replaceDonation} />
		<section><h4>Purpose</h4><p class="pnote">{d.purpose || 'Equipment donation'}</p></section>
		{#if d.notes}<section><h4>Notes</h4><p class="pnote" style="white-space:pre-line">{d.notes}</p></section>{/if}
	{/if}
	{#snippet footer()}<button type="button" class="btn" onclick={closeDetails}>Close</button>{/snippet}
</SidePanel>

{#if showDeedModal}
	<DeedOfDonationModal
		equipment={inventoryItems.filter((item) => !item.archived)}
		onClose={() => (showDeedModal = false)}
		onSaved={refreshDonationsAfterImport}
	/>
{/if}

{#if showDonationImport}
	<SpreadsheetImportModal
		title="Import Donations"
		description="Record many donations at once. Items that match an inventory item by name are added to it; the rest are created."
		columns={DONATION_IMPORT_COLUMNS}
		templateName="donations_import_template"
		onImport={importDonationRows}
		onImported={refreshDonationsAfterImport}
		onClose={() => (showDonationImport = false)}
	/>
{/if}

<!-- ─── MODAL: WALK-IN RETURN / INSPECTION FORM ─────────────────────────── -->
{#if showReturnModal && selectedWalkIn}
	<!-- Same return inspection checklist as student borrow requests -->
	<ItemInspectionModal
		items={returnItems}
		requestId={selectedWalkIn.id}
		studentName={selectedWalkIn.studentName}
		leaderName={hasClass(selectedWalkIn)
			? selectedWalkIn.classCode
			: isRegisteredBorrower(selectedWalkIn)
				? '—'
				: 'Walk-in (Guest)'}
		sessionDate={selectedWalkIn.borrowDate}
		borrowerLabel="Borrower"
		leaderLabel="Class"
		dateLabel="Checkout Date"
		onSubmit={submitWalkInInspection}
		onCancel={closeReturnModal}
	/>
{/if}

