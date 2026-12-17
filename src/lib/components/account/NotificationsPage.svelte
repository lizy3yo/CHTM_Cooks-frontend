<!--
  NotificationsPage
  One inbox for every role (preview PAGES.notifications): All or Unread,
  newest first, unread rows tinted with a pink dot, a click opens what the
  notification is about.
-->
<script lang="ts">
	import '$lib/styles/redesign.css';
	import { goto } from '$app/navigation';
	import { Bell, CheckCheck, ChevronLeft, ChevronRight } from 'lucide-svelte';
	import { notificationsAPI, watchNotifications, type NotificationRecord } from '$lib/api/notifications';
	import { recallView, rememberView } from '$lib/stores/viewMemory.svelte';
	import { formatDate } from '$lib/utils/dates';
	import type { AccountRole } from './accountRoles';

	let { role }: { role: AccountRole } = $props();

	const PAGE_SIZE = 10;
	// The peek also returns the server-rendered seed, so the first HTML has the list.
	const cached = notificationsAPI.peekCachedList(200, 0);
	let notifications = $state<NotificationRecord[]>(cached?.notifications ?? []);
	let unreadCount = $state(cached?.unreadCount ?? 0);
	let loading = $state(!cached);
	const saved = recallView<{ filter: 'all' | 'unread'; currentPage: number }>();
	let currentPage = $state(saved.currentPage ?? 1);
	let filter = $state<'all' | 'unread'>(saved.filter ?? 'all');

	const filtered = $derived(filter === 'all' ? notifications : notifications.filter((n) => !n.isRead));
	const totalPages = $derived(Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)));
	const paged = $derived(filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE));
	rememberView(() => ({ filter, currentPage }));
	$effect(() => {
		if (!loading && currentPage > totalPages) currentPage = totalPages;
	});

	const SUB: Record<AccountRole, string> = {
		custodian: 'Updates on requests, returns and equipment.',
		admin: 'Updates on requests, returns and equipment.',
		instructor: 'Updates on requests from your classes and their returns.',
		superadmin: 'Support messages, system events and user activity.',
		student: 'Updates on approvals, pickups, returns and equipment issues.'
	};
	const EMPTY: Record<AccountRole, string> = {
		custodian: 'You are all caught up.',
		admin: 'You are all caught up.',
		instructor: 'You are all caught up.',
		superadmin: 'Support messages and system events will appear here.',
		student: 'Updates on your requests will appear here as they happen.'
	};

	function ago(value: string): string {
		const ms = Date.now() - new Date(value).getTime();
		const min = Math.floor(ms / 60_000);
		if (min < 1) return 'Just now';
		if (min < 60) return `${min}m ago`;
		const h = Math.floor(min / 60);
		if (h < 24) return `${h}h ago`;
		const d = Math.floor(h / 24);
		if (d < 7) return `${d}d ago`;
		return formatDate(value);
	}
	const initials = (name?: string) =>
		(name ?? '')
			.split(' ')
			.filter(Boolean)
			.slice(0, 2)
			.map((p) => p[0]?.toUpperCase() ?? '')
			.join('') || '?';

	/** `background` keeps the list on screen while it is re-read. */
	async function load(opts: { background?: boolean; keepPage?: boolean; forceRefresh?: boolean } = {}) {
		if (!opts.background) loading = true;
		try {
			const data = await notificationsAPI.list(200, 0, { forceRefresh: opts.forceRefresh });
			notifications = data.notifications;
			unreadCount = data.unreadCount;
			if (!opts.background && !opts.keepPage) currentPage = 1;
		} finally {
			loading = false;
		}
	}
	async function markAllAsRead() {
		if (unreadCount === 0) return;
		await notificationsAPI.markAllAsRead();
		await load({ background: true, forceRefresh: true });
	}
	async function open(n: NotificationRecord) {
		if (!n.isRead) await notificationsAPI.markAsRead(n.id);
		if (n.link) return void goto(n.link);
		await load({ background: true, forceRefresh: true });
	}
	$effect(() => {
		void load({ background: cached !== null, keepPage: true });
		return watchNotifications(() => void load({ background: true }));
	});
</script>

<div class="rd w-full min-w-0">
	<div class="top">
		<div>
			<h1>Notifications</h1>
			<p class="sub">{SUB[role]}</p>
		</div>
		<div class="acts"><button type="button" class="btn" onclick={markAllAsRead} disabled={unreadCount === 0}><CheckCheck size={16} />Mark all as read</button></div>
	</div>

	<div class="seg3" style="display:inline-grid;margin:0 0 16px" role="tablist" aria-label="Show">
		<button type="button" role="tab" aria-selected={filter === 'all'} class={filter === 'all' ? 'on' : ''} onclick={() => ((filter = 'all'), (currentPage = 1))}>All <span class="s" style="margin:0">{notifications.length}</span></button>
		<button type="button" role="tab" aria-selected={filter === 'unread'} class={filter === 'unread' ? 'on' : ''} onclick={() => ((filter = 'unread'), (currentPage = 1))}>Unread <span class="s" style="margin:0">{unreadCount}</span></button>
	</div>

	<div class="tw">
		{#if loading && !notifications.length}
			<p class="empty">Loading notifications…</p>
		{:else if !filtered.length}
			<p class="empty">{filter === 'unread' ? 'No unread notifications. You are all caught up.' : EMPTY[role]}</p>
		{:else}
			{#each paged as n (n.id)}
				{@const photo = (n.metadata?.actorPhotoUrl || n.metadata?.photoUrl) as string | undefined}
				<button type="button" class="nline {n.isRead ? '' : 'unread'}" onclick={() => open(n)}>
					{#if photo}<span class="av sm"><img src={photo} alt="" /></span>{:else if n.metadata?.actorName}<span class="av sm">{initials(n.metadata.actorName as string)}</span>{:else}<span class="thumb"><Bell size={16} /></span>{/if}
					<div><span class="b">{n.title}</span><span class="s">{n.message}</span></div>
					<span class="s nw" title={formatDate(n.createdAt)}>{ago(n.createdAt)}{#if !n.isRead}<span class="dot"></span>{/if}</span>
				</button>
			{/each}
			{#if totalPages > 1}
				<div class="foot">
					<span>Showing {(currentPage - 1) * PAGE_SIZE + 1}–{(currentPage - 1) * PAGE_SIZE + paged.length} of {filtered.length}</span>
					<span class="pages">
						<button type="button" disabled={currentPage < 2} aria-label="Previous page" onclick={() => (currentPage -= 1)}><ChevronLeft size={14} /></button>
						<button type="button" class="on">{currentPage}</button>
						<button type="button" disabled={currentPage >= totalPages} aria-label="Next page" onclick={() => (currentPage += 1)}><ChevronRight size={14} /></button>
					</span>
				</div>
			{/if}
		{/if}
	</div>
</div>
