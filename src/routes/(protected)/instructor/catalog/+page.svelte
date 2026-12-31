<!--
  Instructor · Equipment catalog (approved preview `PAGES.in_catalog`).
  Every piece of lab equipment as photo cards or a list, how many are on the
  shelf, and, for each piece, which students from the instructor's own classes
  have it. Click a card for the details panel; "See who has it" and "Edit
  equipment" open dialogs from there.
-->
<script lang="ts">
	import '$lib/styles/redesign.css';
	import { onMount } from 'svelte';
	import { Search, ChevronRight, Users, Pencil, Check, CircleAlert } from 'lucide-svelte';
	import { sizedItemImage, EAGER_IMAGE_COUNT } from '$lib/utils/itemImage';
	import { formatDate } from '$lib/utils/dates';
	import SearchWithHistory from '$lib/components/ui/SearchWithHistory.svelte';
	import ItemImagePlaceholder from '$lib/components/ui/ItemImagePlaceholder.svelte';
	import SidePanel from '$lib/components/ui/SidePanel.svelte';
	import FactTile from '$lib/components/ui/FactTile.svelte';
	import { openDetails } from '$lib/stores/details.svelte';
	import Dialog from '$lib/components/ui/Dialog.svelte';
	import ListFoot from '$lib/components/superadmin/ListFoot.svelte';
	import { statusTone, statusText, initials } from '$lib/components/requests/requestModel';
	import { user } from '$lib/stores/auth';
	import { toastStore } from '$lib/stores/toast';
	import { catalogAPI, type CatalogResponse, type CatalogFilters, type CatalogItem } from '$lib/api/catalog';
	import { inventoryActivityLogsAPI } from '$lib/api/inventoryActivityLogs';
	import { inventoryItemsAPI, subscribeToInventoryChanges } from '$lib/api/inventory';
	import { replacementObligationsAPI, type ReplacementObligation } from '$lib/api/replacementObligations';
	import { subscribeToTopics } from '$lib/api/realtime';
	import { recallView, rememberView, onViewChange } from '$lib/stores/viewMemory.svelte';

	type Availability = 'all' | 'available' | 'low' | 'none' | 'out';
	type Sort = 'name' | 'category' | 'most' | 'recent';
	type Borrower = Awaited<ReturnType<typeof inventoryItemsAPI.getAllBorrowers>>['borrowers'][number];
	type MyClass = { id: string; code: string; courseCode: string; section: string; courseName?: string };

	// Where the instructor was on this page last time; empty on a fresh load and on the server.
	const saved = recallView<{
		viewMode: 'grid' | 'list';
		searchQuery: string;
		selectedCategory: string;
		availability: Availability;
		sortBy: Sort;
		requiredOnly: boolean;
		currentPage: number;
	}>();

	let viewMode = $state<'grid' | 'list'>(saved.viewMode ?? 'grid');
	let searchQuery = $state(saved.searchQuery ?? '');
	let selectedCategory = $state(saved.selectedCategory ?? 'all');
	let availability = $state<Availability>(saved.availability ?? 'all');
	let sortBy = $state<Sort>(saved.sortBy ?? 'name');
	let requiredOnly = $state(saved.requiredOnly ?? false);
	let currentPage = $state(saved.currentPage ?? 1);

	// ── The catalog ─────────────────────────────────────────────────────────
	// Every item is needed for the counts at the top, so the whole catalog is
	// read (all pages). The first render uses it when cached, otherwise the
	// server seed of the first page, so the page never starts empty.
	const FULL: Omit<CatalogFilters, 'page' | 'limit'> = { availability: 'all', sortBy: 'name' };
	const SEED: CatalogFilters = { availability: 'all', sortBy: 'name', page: 1, limit: 20 };
	const initialCatalog = catalogAPI.peekFullCatalog(FULL) ?? catalogAPI.peekCachedCatalog(SEED);

	let catalogData = $state<CatalogResponse | null>(initialCatalog);
	let isLoading = $state(!initialCatalog);
	let error = $state<string | null>(null);
	const items = $derived(catalogData?.items ?? []);
	const categories = $derived(catalogData?.categories ?? []);
	/** False while only the first page is known (counts at the top wait for the rest). */
	const complete = $derived(!!catalogData && catalogData.items.length >= catalogData.total);

	let inFlight: Promise<void> | null = null;
	let again: { forceRefresh?: boolean } | null = null;

	/**
	 * One read at a time: the full catalog is a large, slow read, and a newer
	 * call must never throw away an older one that is about to land. A call made
	 * while one runs is folded into a single follow-up read.
	 */
	function fetchCatalog(opts: { background?: boolean; forceRefresh?: boolean } = {}): Promise<void> {
		if (inFlight) {
			again = { forceRefresh: (again?.forceRefresh ?? false) || !!opts.forceRefresh };
			return inFlight;
		}
		if (!opts.background && !catalogData) isLoading = true;
		inFlight = (async () => {
			try {
				catalogData = await catalogAPI.getFullCatalog(FULL, { forceRefresh: opts.forceRefresh });
				error = null;
			} catch (err) {
				if (!opts.background || !catalogData) error = err instanceof Error ? err.message : 'The equipment could not be loaded.';
			} finally {
				isLoading = false;
				inFlight = null;
				if (again) {
					const next = again;
					again = null;
					void fetchCatalog({ background: true, ...next });
				}
			}
		})();
		return inFlight;
	}

	/** Without a server seed, show the first page while the whole catalog loads. */
	async function fetchFirstPage(): Promise<void> {
		try {
			const first = await catalogAPI.getCatalog(SEED);
			if (!catalogData) catalogData = first;
			isLoading = false;
		} catch {
			/* the full read reports errors */
		}
	}

	// ── Counts per piece of equipment ───────────────────────────────────────
	const totalOf = (i: CatalogItem) => i.currentCount ?? i.quantity + (i.donations ?? 0);
	const shelfOf = (i: CatalogItem) => Math.max(0, i.available ?? totalOf(i));
	const outOf = (i: CatalogItem) => Math.max(0, i.released ?? 0);
	const toneOf = (i: CatalogItem): 'red' | 'amber' | 'green' => (shelfOf(i) === 0 ? 'red' : shelfOf(i) <= 2 ? 'amber' : 'green');
	const TONE_TEXT = { red: 'None available', amber: 'Running low', green: 'Available' } as const;
	const pctOf = (i: CatalogItem) => (totalOf(i) > 0 ? Math.max(3, Math.min(100, (shelfOf(i) / totalOf(i)) * 100)) : 3);
	const catName = (i: CatalogItem) => i.category || categories.find((c) => c.id === i.categoryId)?.name || 'Uncategorized';
	const thisYear = new Date().getFullYear();
	const short = (d?: string | null) => (d ? formatDate(d).replace(`, ${thisYear}`, '') : '—');

	const stats = $derived({
		kinds: catalogData?.total ?? items.length,
		cats: categories.length || new Set(items.map((i) => i.categoryId || i.category)).size,
		shelf: items.reduce((a, i) => a + shelfOf(i), 0),
		out: items.reduce((a, i) => a + outOf(i), 0),
		none: items.filter((i) => shelfOf(i) === 0).length
	});

	// ── Filters, sort and pages (all on this page, over the whole catalog) ──
	const filtered = $derived.by(() => {
		const q = searchQuery.trim().toLowerCase();
		const rows = items.filter((i) => {
			if (selectedCategory !== 'all' && i.categoryId !== selectedCategory) return false;
			if (requiredOnly && !i.isrequired) return false;
			const t = toneOf(i);
			if (availability === 'available' && t !== 'green') return false;
			if (availability === 'low' && t !== 'amber') return false;
			if (availability === 'none' && t !== 'red') return false;
			if (availability === 'out' && outOf(i) === 0) return false;
			if (q && !`${i.name} ${catName(i)} ${i.specification ?? ''} ${i.description ?? ''}`.toLowerCase().includes(q)) return false;
			return true;
		});
		const byName = (a: CatalogItem, b: CatalogItem) => a.name.localeCompare(b.name);
		if (sortBy === 'category') return rows.sort((a, b) => catName(a).localeCompare(catName(b)) || byName(a, b));
		if (sortBy === 'most') return rows.sort((a, b) => shelfOf(b) - shelfOf(a) || byName(a, b));
		if (sortBy === 'recent') return rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() || byName(a, b));
		return rows.sort(byName);
	});
	const perPage = $derived(viewMode === 'grid' ? 20 : 10);
	const pageCount = $derived(Math.max(1, Math.ceil(filtered.length / perPage)));
	const page = $derived(Math.min(currentPage, pageCount));
	const pageRows = $derived(filtered.slice((page - 1) * perPage, page * perPage));
	const filtersOn = $derived(!!searchQuery || selectedCategory !== 'all' || availability !== 'all' || requiredOnly);

	function clearFilters(): void {
		searchQuery = '';
		selectedCategory = 'all';
		availability = 'all';
		requiredOnly = false;
	}

	function goToPage(p: number): void {
		currentPage = Math.min(Math.max(1, p), pageCount);
		document.querySelector('.icat .tools')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
	}

	// ── Who has it: only students from this instructor's own classes ────────
	// The server sends every active borrower to staff; this page keeps only the
	// ones from the instructor's classes (and requests they approved).
	let myClasses = $state<MyClass[]>([]);
	let borrowers = $state<Borrower[]>([]);
	let borrowersLoaded = $state(false);

	async function loadMyClasses(): Promise<void> {
		try {
			const res = await fetch('/api/class-codes/my-classes', { credentials: 'include' });
			if (res.ok) myClasses = ((await res.json()).classCodes ?? []) as MyClass[];
		} catch {
			/* the list below then shows nobody, never other classes */
		}
	}

	async function loadBorrowers(): Promise<void> {
		try {
			borrowers = (await inventoryItemsAPI.getAllBorrowers()).borrowers ?? [];
		} catch {
			/* keep what was shown */
		} finally {
			borrowersLoaded = true;
		}
	}

	const myIds = $derived(new Set(myClasses.map((c) => String(c.id))));
	const myByCode = $derived(new Map(myClasses.map((c) => [String(c.code).toUpperCase(), c])));
	const myById = $derived(new Map(myClasses.map((c) => [String(c.id), c])));
	const meId = $derived(String($user?.id ?? ''));
	const mine = $derived(
		borrowers.filter((b) => {
			if (b.source === 'walk_in') return !!b.class_code?.code && myByCode.has(String(b.class_code.code).toUpperCase());
			if (b.class_code?.id != null && myIds.has(String(b.class_code.id))) return true;
			return !!meId && String(b.instructor?.id ?? '') === meId;
		})
	);
	const mineByItem = $derived.by(() => {
		const map = new Map<string, Borrower[]>();
		for (const b of mine) {
			const k = String(b.item_id);
			map.set(k, [...(map.get(k) ?? []), b]);
		}
		return map;
	});
	const borrowersOf = (i: CatalogItem | null) => (i ? (mineByItem.get(String(i.id)) ?? []) : []);
	const piecesWith = (list: Borrower[]) => list.reduce((a, b) => a + (b.quantity || 0), 0);

	function classLabel(b: Borrower): string {
		const c = (b.class_code?.id != null && myById.get(String(b.class_code.id))) || (b.class_code?.code ? myByCode.get(String(b.class_code.code).toUpperCase()) : undefined);
		if (c) return `${c.courseCode} · ${c.section}`;
		return b.class_code?.code || 'No class';
	}
	function borrowerStatus(b: Borrower): string {
		const late = !!b.due_date && new Date(b.due_date).getTime() < Date.now();
		if (b.status === 'walk_in' || b.status === 'borrowed') return late ? 'overdue' : 'borrowed';
		return b.status;
	}

	// ── Missing or damaged: pieces students still have to replace ──────────
	let obligations = $state<ReplacementObligation[] | null>(null);
	function loadObligations(): void {
		if (obligations) return;
		replacementObligationsAPI
			.getObligations({ limit: 1000 })
			.then((r) => (obligations = r.obligations ?? []))
			.catch(() => (obligations = []));
	}
	const stillOwed = (o: ReplacementObligation) => Math.max(0, o.balance ?? (o.amount ?? o.quantity) - (o.amountPaid ?? 0));
	const owedOf = (i: CatalogItem) =>
		obligations
			? obligations.filter((o) => String(o.itemId) === String(i.id) && o.status === 'pending').reduce((a, o) => a + stillOwed(o), 0)
			: null;

	// ── Details panel ───────────────────────────────────────────────────────
	let panelId = $state<string | null>(null);
	let panelOpen = $state(false);
	const panelItem = $derived(panelId ? (items.find((i) => i.id === panelId) ?? null) : null);

	function openPanel(i: CatalogItem): void {
		panelId = i.id;
		panelOpen = true;
		loadObligations();
	}

	// ── Who has it dialog ───────────────────────────────────────────────────
	let borrowersFor = $state<CatalogItem | null>(null);

	// ── Edit equipment dialog ───────────────────────────────────────────────
	let editFor = $state<CatalogItem | null>(null);
	let editForm = $state({ name: '', categoryId: '', specification: '', description: '' });
	let isSaving = $state(false);
	let saveError = $state<string | null>(null);

	function openEdit(i: CatalogItem): void {
		editFor = i;
		saveError = null;
		editForm = {
			name: i.name,
			categoryId: i.categoryId || '',
			specification: i.specification || '',
			description: i.description || ''
		};
	}

	async function saveChanges(): Promise<void> {
		if (!editFor) return;
		if (!editForm.name.trim()) return void (saveError = 'Give the equipment a name.');
		if (!editForm.categoryId) return void (saveError = 'Choose a category.');
		const target = editFor;
		try {
			isSaving = true;
			saveError = null;
			const response = await fetch(`/api/inventory/items/${target.id}`, {
				method: 'PATCH',
				credentials: 'include',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					name: editForm.name.trim(),
					categoryId: editForm.categoryId,
					specification: editForm.specification.trim(),
					description: editForm.description.trim()
				})
			});
			if (!response.ok) {
				const data = await response.json().catch(() => ({ error: '' }));
				if (response.status === 401) throw new Error('Your session has expired. Please sign in again.');
				if (response.status === 403) throw new Error('You do not have permission to edit equipment. Ask the custodian to change it.');
				if (response.status === 404) throw new Error('This equipment was not found. It may have been removed.');
				if (response.status === 429) throw new Error('Too many tries. Wait a moment and try again.');
				throw new Error(data.error || `The changes could not be saved (${response.status}).`);
			}
			const updated = await response.json();
			if (catalogData) catalogData = { ...catalogData, items: catalogData.items.map((i) => (i.id === target.id ? { ...i, ...updated } : i)) };
			editFor = null;
			toastStore.success('The equipment details were saved.', 'Saved');
			catalogAPI.invalidateCatalogCache();
			inventoryActivityLogsAPI.invalidateCache();
			fetchCatalog({ background: true, forceRefresh: true }).catch(() => {});
		} catch (err) {
			saveError = err instanceof Error ? err.message : 'The changes could not be saved.';
		} finally {
			isSaving = false;
		}
	}

	onMount(() => {
		// Resolves from cache unless the realtime hub has flagged a change.
		const seeded = !!catalogData;
		fetchCatalog({ background: seeded });
		if (!seeded) void fetchFirstPage();
		void loadMyClasses();
		void loadBorrowers();
		const interval = setInterval(() => fetchCatalog({ background: true }), 120_000);
		const unsubInventory = subscribeToInventoryChanges((event) => {
			// A (re)connect is not news: the cache already knows if anything changed.
			if (event.reason !== 'change') return;
			fetchCatalog({ background: true, forceRefresh: true });
			if (obligations) {
				obligations = null;
				if (panelOpen) loadObligations();
			}
		});
		// Borrowers change with requests and walk-ins (one shared realtime hub).
		const unsubBorrowers = subscribeToTopics(['borrow_request_change', 'walk_in_change'], (reason) => {
			if (reason === 'change') void loadBorrowers();
		});
		return () => {
			clearInterval(interval);
			unsubInventory();
			unsubBorrowers();
		};
	});

	// Back to page 1 when the filters or layout change (not on open: that would
	// undo a remembered page number).
	onViewChange(
		() => [searchQuery, selectedCategory, availability, sortBy, requiredOnly, viewMode],
		() => (currentPage = 1)
	);

	rememberView(() => ({ viewMode, searchQuery, selectedCategory, availability, sortBy, requiredOnly, currentPage }));
</script>

<svelte:head>
	<title>Equipment catalog - Instructor Portal</title>
	<meta name="description" content="Every piece of lab equipment, how many are on the shelf and who has the rest." />
</svelte:head>

{#snippet photo(i: CatalogItem, size: number)}
	<span class="eph" style="--s:{size}px">{#if i.picture}<img src={sizedItemImage(i.picture, size)} alt="" loading="lazy" />{:else}<ItemImagePlaceholder size="sm" />{/if}</span>
{/snippet}

{#snippet stockBar(i: CatalogItem)}
	<span class="ebar {toneOf(i) === 'green' ? '' : toneOf(i)}"><i style="width:{pctOf(i)}%"></i></span>
{/snippet}

<div class="rd w-full min-w-0 icat">
	<div class="top">
		<div>
			<h1>Equipment catalog</h1>
			<p class="sub">Every piece of lab equipment, how many are on the shelf and who has the rest.</p>
		</div>
	</div>

	<div class="mbar">
		<button type="button" class="stat" onclick={clearFilters} title="Show all equipment">
			<p class="ml">Equipment kinds</p>
			<p class="mv">{isLoading && !items.length ? '—' : stats.kinds}</p>
			<p class="mh">in {stats.cats} {stats.cats === 1 ? 'category' : 'categories'}</p>
		</button>
		<button type="button" class="stat" onclick={() => (availability = 'available')} title="Show equipment that is on the shelf">
			<p class="ml"><span class="dot d-green"></span>Pieces on the shelf</p>
			<p class="mv">{complete ? stats.shelf.toLocaleString() : '—'}</p>
			<p class="mh">ready to borrow</p>
		</button>
		<button type="button" class="stat" onclick={() => (availability = 'out')} title="Show equipment that students have now">
			<p class="ml">Pieces borrowed</p>
			<p class="mv">{complete ? stats.out.toLocaleString() : '—'}</p>
			<p class="mh">out with students</p>
		</button>
		<button type="button" class="stat" onclick={() => (availability = 'none')} title="Show equipment with no pieces on the shelf">
			<p class="ml"><span class="dot d-red"></span>None available</p>
			<p class="mv {stats.none ? 'c-red' : ''}">{complete ? stats.none : '—'}</p>
			<p class="mh">all pieces out</p>
		</button>
	</div>

	<div class="tools">
		<div class="search">
			<Search size={16} />
			<SearchWithHistory
				bind:value={searchQuery}
				onSearch={(q) => (searchQuery = q)}
				storageKey={`catalog:${$user?.id ?? 'guest'}`}
				id="catalog-search"
				placeholder="Search by name, size or description"
				ariaLabel="Search equipment"
			/>
		</div>
		<select aria-label="Category" bind:value={selectedCategory}>
			<option value="all">All categories</option>
			{#each categories as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
		</select>
		<select aria-label="Availability" bind:value={availability}>
			<option value="all">Any availability</option>
			<option value="available">Available</option>
			<option value="low">Running low</option>
			<option value="none">None available</option>
			<option value="out">Some borrowed now</option>
		</select>
		<select aria-label="Sort" bind:value={sortBy}>
			<option value="name">Name (A–Z)</option>
			<option value="category">Category</option>
			<option value="most">Most available</option>
			<option value="recent">Recently added</option>
		</select>
		<div class="seg tight" role="group" aria-label="Which equipment">
			<button type="button" class={!requiredOnly ? 'on' : ''} aria-pressed={!requiredOnly} onclick={() => (requiredOnly = false)}>All</button>
			<button type="button" class={requiredOnly ? 'on' : ''} aria-pressed={requiredOnly} onclick={() => (requiredOnly = true)}>Required</button>
		</div>
		<div class="seg tight" role="group" aria-label="Layout">
			<button type="button" class={viewMode === 'grid' ? 'on' : ''} aria-pressed={viewMode === 'grid'} onclick={() => (viewMode = 'grid')}>Cards</button>
			<button type="button" class={viewMode === 'list' ? 'on' : ''} aria-pressed={viewMode === 'list'} onclick={() => (viewMode = 'list')}>List</button>
		</div>
	</div>

	{#if error}
		<div class="callout danger">
			<CircleAlert size={18} />
			<span>The equipment could not be loaded. {error}</span>
			<button type="button" class="btn sm" onclick={() => fetchCatalog({ forceRefresh: true })}>Try again</button>
		</div>
	{/if}

	{#if isLoading && !items.length}
		<div class="tw"><p class="empty">Loading the equipment…</p></div>
	{:else if !filtered.length}
		<div class="tw">
			<p class="empty">
				{searchQuery ? `No equipment matches “${searchQuery}”. Try another name.` : 'No equipment matches. Try another name.'}
				{#if filtersOn}<br /><button type="button" class="link" onclick={clearFilters}>Clear the filters</button>{/if}
			</p>
		</div>
	{:else if viewMode === 'grid'}
		<div class="eqgrid">
			{#each pageRows as item, i (item.id)}
				<div
					class="eqcard"
					role="button"
					tabindex="0"
					aria-label="Open {item.name}"
					onclick={() => openPanel(item)}
					onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), openPanel(item))}
				>
					<div class="eqph">
						{#if item.picture}
							<img src={sizedItemImage(item.picture, 240)} alt="" width="240" height="140" loading={i < EAGER_IMAGE_COUNT ? 'eager' : 'lazy'} fetchpriority={i < EAGER_IMAGE_COUNT ? 'high' : 'auto'} />
						{:else}
							<span class="eqnone"><ItemImagePlaceholder size="lg" /></span>
						{/if}
						{#if item.isrequired}<span class="badge t-violet eqreq">Required</span>{/if}
					</div>
					<div class="eqb">
						<b>{item.name}</b>
						<small>{catName(item)}{item.specification ? ` · ${item.specification}` : ''}</small>
						<div class="eqline">
							<span><b class={shelfOf(item) ? '' : 'c-red'}>{shelfOf(item)}</b> of {totalOf(item)} on the shelf</span>
							<span class="badge t-{toneOf(item)}">{TONE_TEXT[toneOf(item)]}</span>
						</div>
						{@render stockBar(item)}
					</div>
				</div>
			{/each}
		</div>
		<div class="tw catfoot">
			<ListFoot page={page} total={filtered.length} per={perPage} note="click a card for the details" onpage={goToPage} />
		</div>
	{:else}
		<div class="tw">
			<table>
				<colgroup><col style="width:38%" /><col style="width:16%" /><col style="width:20%" /><col style="width:16%" /><col style="width:36px" /></colgroup>
				<thead><tr><th>Equipment</th><th>Category</th><th>On the shelf</th><th>Status</th><th></th></tr></thead>
				<tbody>
					{#each pageRows as item (item.id)}
						<tr class="r" tabindex="0" onclick={() => openPanel(item)} onkeydown={(e) => e.key === 'Enter' && openPanel(item)}>
							<td data-l="Equipment">
								<div class="who">
									{@render photo(item, 40)}
									<div>
										<span class="b">{item.name}</span>
										<span class="s">{item.specification || '—'}{#if item.isrequired}{' · '}<span class="badge t-violet">Required</span>{/if}</span>
									</div>
								</div>
							</td>
							<td data-l="Category">{catName(item)}</td>
							<td data-l="On the shelf"><span class="b">{shelfOf(item)} of {totalOf(item)}</span>{@render stockBar(item)}</td>
							<td data-l="Status"><span class="badge t-{toneOf(item)}">{TONE_TEXT[toneOf(item)]}</span></td>
							<td class="chev"><ChevronRight size={16} /></td>
						</tr>
					{/each}
				</tbody>
			</table>
			<ListFoot page={page} total={filtered.length} per={perPage} onpage={goToPage} />
		</div>
	{/if}

	{#if panelItem}
		{@const p = panelItem}
		{@const who = borrowersOf(p)}
		{@const owed = owedOf(p)}
		{@const diff = totalOf(p) - (p.eomCount ?? totalOf(p))}
		<SidePanel open={panelOpen} title={p.name} tone={toneOf(p)} onclose={() => (panelOpen = false)}>
			{#snippet media()}
				<span class="eph lg" style="--s:52px">{#if p.picture}<img src={sizedItemImage(p.picture, 104)} alt="" />{:else}<ItemImagePlaceholder size="sm" />{/if}</span>
			{/snippet}
			{#snippet subtitle()}
				{p.specification ? `${p.specification} · ` : ''}{catName(p)}
			{/snippet}
			{#snippet badges()}<span class="badge t-{toneOf(p)}">{TONE_TEXT[toneOf(p)]}</span>{#if p.isrequired}<span class="badge t-violet">Required</span>{/if}{/snippet}

			<section>
				<h4>Count right now</h4>
				<dl class="pfacts">
					<FactTile label="On the shelf" value={shelfOf(p)} tone={shelfOf(p) ? '' : 'c-red'} onclick={() => openDetails('equipment', p.id, 'shelf')} />
					<FactTile label="Borrowed" value={outOf(p)} onclick={() => (borrowersFor = p)} />
					<FactTile label="Total pieces" value={totalOf(p)} onclick={() => openDetails('equipment', p.id, 'count')} />
					<FactTile label="Missing or damaged" value={owed ?? '…'} tone={owed ? 'c-red' : ''} onclick={() => openDetails('equipment', p.id, 'owed')} />
				</dl>
			</section>
			<section>
				<h4>Equipment details</h4>
				<dl class="pfacts">
					<FactTile label="Category" value={catName(p)} onclick={() => openDetails('equipment', p.id, 'category')} />
					<FactTile label="Specification" value={p.specification || '—'} onclick={() => openDetails('equipment', p.id, 'size')} />
					<FactTile label="Last month's count" value={p.eomCount ?? '—'} onclick={() => openDetails('equipment', p.id, 'count')} />
					<FactTile label="Difference" value={diff < 0 ? `−${-diff}` : diff > 0 ? `+${diff}` : '0'} tone={diff < 0 ? 'c-red' : ''} onclick={() => openDetails('equipment', p.id, 'count')} />
				</dl>
			</section>
			{#if p.description}
				<section>
					<h4>About</h4>
					<p class="pnote">{p.description}</p>
				</section>
			{/if}
			<section>
				<h4>Who has it from your classes · {piecesWith(who)}</h4>
				<ul class="plines">
					{#if !borrowersLoaded}
						<li><span class="s">Loading…</span></li>
					{:else if !who.length}
						<li><span class="s">Nobody from your classes has it right now.</span></li>
					{:else}
						{#each who.slice(0, 3) as b, k (k)}
							<li><span>{b.student?.name ?? 'Unknown student'}</span><span class="s">{classLabel(b)} · due {short(b.due_date)}</span></li>
						{/each}
						{#if who.length > 3}<li><span class="s">{who.length - 3} more · press See who has it</span></li>{/if}
					{/if}
				</ul>
			</section>

			{#snippet footer()}
				<button type="button" class="btn primary" onclick={() => (borrowersFor = p)}>See who has it</button>
				<button type="button" class="btn" onclick={() => openEdit(p)}>Edit equipment</button>
			{/snippet}
		</SidePanel>
	{/if}

	{#if borrowersFor}
		{@const b4 = borrowersFor}
		{@const list = borrowersOf(b4)}
		<Dialog open={!!borrowersFor} size="wide" title="Who has {b4.name}" subtitle="Students from your classes who have it right now. Other classes are not shown." onclose={() => (borrowersFor = null)}>
			{#snippet icon()}<Users size={22} />{/snippet}
			<div class="mtiles btiles" style="grid-column:1/-1">
				<div class="mtile" style="--tc:#6b7280"><span><i></i>Total pieces</span><b>{totalOf(b4)}</b></div>
				<div class="mtile" style="--tc:#059669"><span><i></i>On the shelf</span><b>{shelfOf(b4)}</b></div>
				<div class="mtile" style="--tc:#7c3aed"><span><i></i>Borrowed</span><b>{outOf(b4)}</b></div>
			</div>
			<div style="grid-column:1/-1">
				{#if !borrowersLoaded}
					<p class="pnote">Loading who has it…</p>
				{:else if !list.length}
					<p class="empty" style="padding:20px 8px">Nobody from your classes has it right now.</p>
				{:else}
					{#each list as b, k (k)}
						{@const st = borrowerStatus(b)}
						<div class="pickrow brow">
							<span class="av sm">{initials(b.student?.name ?? '?')}</span>
							<div class="bwho">
								<b>{b.student?.name ?? 'Unknown student'}</b>
								<small>{classLabel(b)}{b.source === 'walk_in' ? ` · Walk-in ${b.reference ?? ''}` : b.instructor?.name ? ` · ${b.instructor.name}` : ''}</small>
							</div>
							<div class="bq">
								<b>{b.quantity} {b.quantity === 1 ? 'piece' : 'pieces'}</b>
								<small>due {short(b.due_date)}</small>
							</div>
							<span class="badge {statusTone(st)}">{statusText(st)}</span>
						</div>
					{/each}
				{/if}
			</div>
			{#snippet footer()}
				<button type="button" class="btn" onclick={() => (borrowersFor = null)}>Close</button>
			{/snippet}
		</Dialog>
	{/if}

	{#if editFor}
		<Dialog open={!!editFor} title="Edit equipment" subtitle={editFor.name} busy={isSaving} onclose={() => (editFor = null)}>
			{#snippet icon()}<Pencil size={22} />{/snippet}
			<label class="fld full"><span>Name</span><input type="text" bind:value={editForm.name} disabled={isSaving} /></label>
			<label class="fld">
				<span>Category</span>
				<select bind:value={editForm.categoryId} disabled={isSaving}>
					<option value="" disabled>Choose a category</option>
					{#each categories as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
				</select>
			</label>
			<label class="fld"><span>Specification</span><input type="text" bind:value={editForm.specification} placeholder="e.g. 8 inches" disabled={isSaving} /></label>
			<label class="fld full"><span>Description</span><textarea rows="3" bind:value={editForm.description} disabled={isSaving}></textarea></label>
			{#if saveError}<p class="fld full" role="alert"><small class="err">{saveError}</small></p>{/if}
			{#snippet footer()}
				<button type="button" class="btn" onclick={() => (editFor = null)} disabled={isSaving}>Cancel</button>
				<button type="button" class="btn primary" onclick={saveChanges} disabled={isSaving || !editForm.name.trim() || !editForm.categoryId}>
					<Check size={15} />{isSaving ? 'Saving…' : 'Save changes'}
				</button>
			{/snippet}
		</Dialog>
	{/if}
</div>

<style>
	/* Preview extra.css: equipment cards, switches and the card grid. */
	.icat .seg {
		display: inline-flex;
		border: 1px solid var(--line);
		border-radius: 10px;
		overflow: hidden;
		background: var(--card);
		margin: 0;
	}
	.icat .seg button {
		border: 0;
		background: none;
		font-size: 13px;
		padding: 8px 14px;
		min-height: 38px;
		cursor: pointer;
		color: var(--text2);
		border-left: 1px solid var(--line);
		display: flex;
		align-items: center;
	}
	.icat .seg button:first-child {
		border-left: 0;
	}
	.icat .seg button:hover {
		background: var(--soft);
	}
	.icat .seg button.on {
		background: var(--sel);
		color: var(--pink);
		font-weight: 600;
	}
	.icat .eqgrid {
		display: grid;
		/* At most five per row (four 14px gaps); fewer when a card would drop under 210px. */
		grid-template-columns: repeat(auto-fill, minmax(max(210px, calc((100% - 56px) / 5 - 0.5px)), 1fr));
		gap: 14px;
	}
	.icat .eqcard {
		background: var(--card);
		border: 1px solid var(--line);
		border-radius: 14px;
		overflow: hidden;
		box-shadow: var(--shadow);
		cursor: pointer;
		display: flex;
		flex-direction: column;
		min-width: 0;
		transition: transform 0.12s, box-shadow 0.12s, border-color 0.12s;
	}
	.icat .eqcard:hover {
		transform: translateY(-2px);
		border-color: color-mix(in srgb, var(--pink) 35%, var(--line));
		box-shadow: 0 8px 22px rgba(15, 23, 42, 0.08);
	}
	.icat .eqcard:focus-visible {
		outline: 2px solid #f472b6;
		outline-offset: 1px;
	}
	.icat .eqph {
		position: relative;
		background: var(--soft);
		display: grid;
		place-items: center;
		height: 140px;
	}
	.icat .eqph img {
		width: 100%;
		height: 140px;
		object-fit: cover;
		display: block;
		background: #f8fafc;
	}
	.icat .eqnone {
		width: 100%;
		height: 100%;
		display: grid;
		color: var(--muted);
	}
	.icat .eqreq {
		position: absolute;
		top: 10px;
		left: 10px;
		z-index: 1;
	}
	/* The badge sits on a photo: keep it solid so it reads in dark mode too. */
	:global(html.dark) .icat .eqreq {
		background: #2e1065;
		color: #ddd6fe;
	}
	.icat .eqb {
		padding: 12px 14px;
		display: flex;
		flex-direction: column;
		gap: 4px;
		flex: 1;
		min-width: 0;
	}
	.icat .eqb > b {
		font-size: 14px;
		color: var(--text);
		overflow-wrap: anywhere;
	}
	.icat .eqb > small {
		color: var(--muted);
		font-size: 12px;
	}
	.icat .eqline {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 6px;
		font-size: 12.5px;
		color: var(--text2);
		margin-top: auto;
		padding-top: 6px;
	}
	.icat .eqline b {
		color: var(--text);
	}
	.icat .eqline b.c-red {
		color: var(--red);
	}
	.icat .ebar {
		display: block;
		height: 3px;
		border-radius: 2px;
		background: var(--soft);
		margin-top: 6px;
		overflow: hidden;
	}
	.icat .ebar i {
		display: block;
		height: 100%;
		border-radius: 2px;
		background: var(--pink);
	}
	.icat .ebar.red i {
		background: #dc2626;
	}
	.icat .ebar.amber i {
		background: #d97706;
	}
	.icat .catfoot {
		margin-top: 14px;
	}
	.icat .catfoot :global(.foot) {
		border-top: 0;
	}
	.icat .callout.danger {
		border-color: #fecaca;
		background: #fef2f2;
		color: #991b1b;
	}
	:global(html.dark) .icat .callout.danger {
		background: #2a1215;
		border-color: #7f1d1d;
		color: #fecaca;
	}
	.icat .tw .s .badge {
		font-size: 11px;
		padding: 0 7px;
	}
	/* Who has it dialog: tiles keep the preview's five-column width. */
	.btiles {
		grid-template-columns: repeat(5, minmax(0, 1fr));
	}
	@media (max-width: 700px) {
		.btiles {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}
	/* Who has it dialog rows */
	.brow {
		margin: 0 0 6px;
		cursor: default;
	}
	.bwho {
		flex: 1;
		min-width: 0;
	}
	.bq {
		text-align: right;
	}
	.bq small {
		display: block;
	}
	/* phones (preview phone rules) */
	@media (max-width: 599px) {
		.icat .tools {
			gap: 8px;
		}
		.icat .tools .search {
			flex: 1 1 100%;
		}
		.icat .tools select {
			flex: 1 1 calc(50% - 4px);
			min-width: 0;
		}
		.icat .tools .seg.tight {
			flex: 1 1 calc(50% - 4px);
			display: flex;
		}
		.icat .tools .seg.tight button {
			flex: 1;
		}
		.icat .eqgrid {
			grid-template-columns: 1fr 1fr;
			gap: 10px;
		}
		.icat .eqph,
		.icat .eqph img {
			height: 104px;
		}
		.icat .eqb {
			padding: 10px;
		}
		.icat .eqb > b {
			font-size: 13.5px;
		}
		.icat .eqb > small {
			font-size: 11.5px;
			white-space: nowrap;
			overflow: hidden;
			text-overflow: ellipsis;
		}
		.icat .eqline {
			flex-direction: column;
			align-items: flex-start;
			gap: 4px;
		}
		.icat .eqline .badge {
			font-size: 11px;
		}
		.brow {
			flex-wrap: wrap;
		}
		.bq {
			text-align: left;
			margin-left: 42px;
		}
	}
	@media (max-width: 699px) {
		.icat .btn.sm {
			min-height: 36px;
			padding-left: 12px;
			padding-right: 12px;
		}
	}
</style>
