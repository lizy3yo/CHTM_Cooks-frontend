<!--
  Support inbox, shared by the superadmin and admins (the support desk)
  (preview PAGES.sa_support in more-preview/a_superadmin.js):
  tickets on the left, the open conversation on the right, like an email
  app. The status is changed from the conversation header; unread tickets
  show a pink count. The open ticket falls back to the first one in view.
-->
<script lang="ts">
	import '$lib/styles/redesign.css';

	/** Portal name for the tab title, e.g. "Superadmin" or "Admin". */
	let { portal }: { portal: string } = $props();
	import { onMount, onDestroy, tick } from 'svelte';
	import { toastStore } from '$lib/stores/toast';
	import { user } from '$lib/stores/auth';
	import { peekSupportTickets, rememberSupportTickets } from '$lib/api/supportTickets';
	import { recallView, rememberView } from '$lib/stores/viewMemory.svelte';
	import { formatDate, formatDateTime } from '$lib/utils/dates';
	import { RefreshCw, Search, ChevronRight } from 'lucide-svelte';

	// ─── Types ────────────────────────────────────────────────────────────────

	type TicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

	interface ChatEntry {
		id: string;
		sender: 'student' | 'superadmin';
		senderId: string;
		senderName: string;
		body: string;
		sentAt: string;
	}

	type OwnerRole = 'student' | 'instructor' | 'custodian';

	interface Ticket {
		id: string;
		studentId: string;
		ownerRole?: OwnerRole;
		studentName?: string;
		studentEmail?: string;
		subject: string;
		messages: ChatEntry[];
		status: TicketStatus;
		lastMessageAt: string;
		unreadBySuperadmin: number;
		unreadByStudent: number;
		createdAt: string;
		updatedAt: string;
	}

	// ─── State ────────────────────────────────────────────────────────────────

	// First render (server and hydration): start from the server seed of the
	// same read loadTickets() makes, so the inbox renders with its tickets.
	const initialTickets = peekSupportTickets<{ tickets?: Ticket[] }>();
	let tickets = $state<Ticket[]>(initialTickets?.tickets ?? []);
	let loadingTickets = $state(false);
	// A list (even an empty one) is on screen: refreshes happen quietly, and the
	// "Loading" placeholder is only for the very first read.
	let ticketsKnown = $state(initialTickets !== null);
	/** The ticket picked by a click; the open one falls back to the first in view. */
	let selectedId = $state<string | null>(null);
	let replyBody = $state('');
	let sendingReply = $state(false);
	let updatingStatus = $state(false);
	const saved = recallView<{
		searchQuery: string;
		statusFilter: TicketStatus | 'all';
		roleFilter: OwnerRole | 'all';
	}>();
	let searchQuery = $state(saved.searchQuery ?? '');
	let statusFilter = $state<TicketStatus | 'all'>(saved.statusFilter ?? 'all');
	let roleFilter = $state<OwnerRole | 'all'>(saved.roleFilter ?? 'all');

	rememberView(() => ({ searchQuery, statusFilter, roleFilter }));

	// SSE
	let sseSource: EventSource | null = null;
	let sseRetry: ReturnType<typeof setTimeout> | null = null;

	// Chat scroll
	let chatContainer = $state<HTMLDivElement | null>(null);

	// ─── Helpers ─────────────────────────────────────────────────────────────

	const STATUS: Record<TicketStatus, [string, string]> = {
		open: ['Open', 't-blue'],
		in_progress: ['In progress', 't-amber'],
		resolved: ['Resolved', 't-green'],
		closed: ['Closed', 't-gray']
	};
	const statusLabel = (s: TicketStatus) => STATUS[s]?.[0] ?? s;
	const statusTone = (s: TicketStatus) => STATUS[s]?.[1] ?? 't-gray';

	const ROLE: Record<OwnerRole, [string, string]> = {
		student: ['Student', 't-blue'],
		instructor: ['Instructor', 't-violet'],
		custodian: ['Custodian', 't-green']
	};
	const roleLabel = (r?: OwnerRole) => ROLE[r ?? 'student']?.[0] ?? 'User';
	const roleTone = (r?: OwnerRole) => ROLE[r ?? 'student']?.[1] ?? 't-gray';

	const initials = (n?: string) => (n ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';

	/** "Just now", "5m ago", "3h ago", "Yesterday", then the date. */
	function formatTime(iso: string): string {
		const d = new Date(iso);
		const diffMin = Math.floor((Date.now() - d.getTime()) / 60_000);
		if (diffMin < 1) return 'Just now';
		if (diffMin < 60) return `${diffMin}m ago`;
		const diffH = Math.floor(diffMin / 60);
		if (diffH < 24) return `${diffH}h ago`;
		if (diffH < 48) return 'Yesterday';
		return formatDate(d).replace(`, ${new Date().getFullYear()}`, '');
	}
	/** "Dec 17, 9:02 AM" (this year) or the full date and time. */
	const msgTime = (iso: string) => formatDateTime(iso).replace(`, ${new Date().getFullYear()} ·`, ',');

	/** The AI assistant answers as a superadmin message named ARIA. */
	const isAria = (m: ChatEntry) => m.sender === 'superadmin' && m.senderName === 'ARIA';
	const isMine = (m: ChatEntry) => m.sender === 'superadmin' && !isAria(m);
	function senderLabel(m: ChatEntry): string {
		if (isAria(m)) return 'ARIA · AI assistant';
		if (isMine(m)) return m.senderId && $user?.id && String(m.senderId) === String($user.id) ? 'You' : m.senderName;
		return m.senderName;
	}

	async function scrollToBottom() {
		await tick();
		if (chatContainer) {
			chatContainer.scrollTop = chatContainer.scrollHeight;
		}
	}

	// ─── Filtered tickets ─────────────────────────────────────────────────────

	const filteredTickets = $derived.by(() => {
		let result = tickets;
		if (statusFilter !== 'all') {
			result = result.filter((t) => t.status === statusFilter);
		}
		if (roleFilter !== 'all') {
			result = result.filter((t) => (t.ownerRole ?? 'student') === roleFilter);
		}
		if (searchQuery.trim()) {
			const q = searchQuery.toLowerCase();
			result = result.filter(
				(t) =>
					t.subject.toLowerCase().includes(q) ||
					(t.studentName ?? '').toLowerCase().includes(q) ||
					(t.studentEmail ?? '').toLowerCase().includes(q)
			);
		}
		return result;
	});

	/** The open conversation: the clicked ticket while it is in view, else the first one in view. */
	const selectedTicket = $derived(filteredTickets.find((t) => t.id === selectedId) ?? filteredTickets[0] ?? null);

	const stats = $derived.by(() => {
		const now = new Date();
		const thisMonth = (iso: string) => {
			const d = new Date(iso);
			return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
		};
		const oldest = tickets.reduce<string | null>((o, t) => (!o || t.createdAt < o ? t.createdAt : o), null);
		return {
			total: tickets.length,
			open: tickets.filter((t) => t.status === 'open').length,
			inProgress: tickets.filter((t) => t.status === 'in_progress').length,
			resolvedThisMonth: tickets.filter((t) => t.status === 'resolved' && thisMonth(t.updatedAt)).length,
			since: oldest ? new Date(oldest).toLocaleDateString('en-US', { month: 'long', year: oldest.slice(0, 4) === String(now.getFullYear()) ? undefined : 'numeric' }) : null
		};
	});

	// ─── API calls ────────────────────────────────────────────────────────────

	async function loadTickets() {
		loadingTickets = true;
		try {
			const res = await fetch('/api/support');
			if (!res.ok) throw new Error('Failed to load tickets');
			const data = await res.json();
			rememberSupportTickets(data);
			ticketsKnown = true;
			tickets = data.tickets ?? [];
		} catch {
			toastStore.error('Could not load the support tickets. Please try again.');
		} finally {
			loadingTickets = false;
		}
	}

	/** A click on a ticket opens it and marks its messages as read. */
	async function openTicket(ticket: Ticket) {
		selectedId = ticket.id;
		if (ticket.unreadBySuperadmin > 0) {
			await fetch(`/api/support?ticketId=${ticket.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ markRead: true })
			});
			tickets = tickets.map((t) => (t.id === ticket.id ? { ...t, unreadBySuperadmin: 0 } : t));
		}
		await scrollToBottom();
	}

	async function sendReply() {
		const ticket = selectedTicket;
		if (!replyBody.trim() || !ticket) return;
		sendingReply = true;
		const body = replyBody.trim();
		replyBody = '';
		try {
			const res = await fetch(`/api/support?ticketId=${ticket.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ message: body })
			});
			if (!res.ok) throw new Error('Failed to send reply');
			const updated: Ticket = await res.json();
			selectedId = updated.id;
			tickets = tickets.map((t) => (t.id === updated.id ? updated : t));
			await scrollToBottom();
		} catch {
			toastStore.error('Your reply was not sent. Please try again.');
			replyBody = body;
		} finally {
			sendingReply = false;
		}
	}

	async function updateStatus(newStatus: TicketStatus) {
		const ticket = selectedTicket;
		if (!ticket || newStatus === ticket.status) return;
		updatingStatus = true;
		try {
			const res = await fetch(`/api/support?ticketId=${ticket.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ status: newStatus })
			});
			if (!res.ok) throw new Error('Failed to update status');
			const updated: Ticket = await res.json();
			selectedId = updated.id;
			tickets = tickets.map((t) => (t.id === updated.id ? updated : t));
			toastStore.success(`The ticket is now "${statusLabel(newStatus)}".`);
		} catch {
			toastStore.error('Could not change the ticket status.');
		} finally {
			updatingStatus = false;
		}
	}

	function handleReplyKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			sendReply();
		}
	}

	// ─── SSE ─────────────────────────────────────────────────────────────────

	function connectSSE() {
		if (sseSource) sseSource.close();
		sseSource = new EventSource('/api/support/stream');
		sseSource.onmessage = (e) => {
			try {
				const evt = JSON.parse(e.data);
				if (evt.type === 'heartbeat' || evt.type === 'connected') return;
				loadTickets();
			} catch {
				// ignore
			}
		};
		sseSource.onerror = () => {
			sseSource?.close();
			sseRetry = setTimeout(connectSSE, 5_000);
		};
	}

	// ─── Lifecycle ────────────────────────────────────────────────────────────

	onMount(() => {
		loadTickets();
		connectSSE();
	});

	onDestroy(() => {
		sseSource?.close();
		if (sseRetry) clearTimeout(sseRetry);
	});

	$effect(() => {
		if (selectedTicket?.messages) {
			scrollToBottom();
		}
	});
</script>

<svelte:head>
	<title>Support inbox | CHTM Cooks {portal}</title>
</svelte:head>

<div class="rd w-full min-w-0">
	<div class="top">
		<div>
			<h1>Support inbox</h1>
			<p class="sub">Questions from students, instructors and custodians.</p>
		</div>
		<div class="acts">
			<button type="button" class="btn" onclick={loadTickets} disabled={loadingTickets}><RefreshCw size={16} class={loadingTickets ? 'animate-spin' : ''} />Refresh</button>
		</div>
	</div>

	<div class="mbar">
		<button type="button" class="stat" onclick={() => (statusFilter = 'open')}>
			<p class="ml"><span class="dot d-blue"></span>Open tickets</p>
			<p class="mv">{stats.open}</p>
			<p class="mh">waiting for a reply</p>
		</button>
		<button type="button" class="stat" onclick={() => (statusFilter = 'in_progress')}>
			<p class="ml"><span class="dot d-amber"></span>Tickets in progress</p>
			<p class="mv">{stats.inProgress}</p>
			<p class="mh">being handled</p>
		</button>
		<button type="button" class="stat" onclick={() => (statusFilter = 'resolved')}>
			<p class="ml"><span class="dot d-green"></span>Resolved tickets</p>
			<p class="mv">{stats.resolvedThisMonth}</p>
			<p class="mh">this month</p>
		</button>
		<button type="button" class="stat" onclick={() => (statusFilter = 'all')}>
			<p class="ml">All tickets</p>
			<p class="mv">{stats.total}</p>
			<p class="mh">{stats.since ? `since ${stats.since}` : 'none yet'}</p>
		</button>
	</div>

	<div class="inbox">
		<div class="card tklist">
			<label class="search tkfind"><Search size={16} /><input type="search" bind:value={searchQuery} placeholder="Search by subject, name or email" aria-label="Search tickets" /></label>
			<div class="dseg" role="tablist" aria-label="Ticket status">
				{#each [['all', 'All'], ['open', 'Open'], ['in_progress', 'In progress'], ['resolved', 'Resolved'], ['closed', 'Closed']] as [v, l] (v)}
					<button type="button" role="tab" class={statusFilter === v ? 'on' : ''} aria-selected={statusFilter === v} onclick={() => (statusFilter = v as TicketStatus | 'all')}>{l}</button>
				{/each}
			</div>
			<div class="tkcap">
				<span>{filteredTickets.length} {filteredTickets.length === 1 ? 'ticket' : 'tickets'}</span>
				<select bind:value={roleFilter} aria-label="Who asked">
					<option value="all">From everyone</option>
					<option value="student">From students</option>
					<option value="instructor">From instructors</option>
					<option value="custodian">From custodians</option>
				</select>
			</div>
			<div class="tkrows">
				{#if loadingTickets && !ticketsKnown}
					<p class="empty">Loading tickets…</p>
				{:else}
					{#each filteredTickets as ticket (ticket.id)}
						<button type="button" class="tkrow {selectedTicket?.id === ticket.id ? 'on' : ''}" onclick={() => openTicket(ticket)}>
							<span class="av sm">{initials(ticket.studentName)}</span>
							<span class="tkt">
								<b><span class="subj">{ticket.subject}</span>{#if ticket.unreadBySuperadmin > 0}<span class="cnt" aria-label="{ticket.unreadBySuperadmin} unread">{ticket.unreadBySuperadmin}</span>{/if}</b>
								<small>{ticket.studentName ?? 'Unknown'} · {roleLabel(ticket.ownerRole)}</small>
							</span>
							<span class="tkm"><span class="badge {statusTone(ticket.status)}">{statusLabel(ticket.status)}</span><small>{formatTime(ticket.lastMessageAt)}</small></span>
						</button>
					{:else}
						<p class="empty">{searchQuery ? `Nothing matches “${searchQuery}”.` : 'No tickets here.'}</p>
					{/each}
				{/if}
			</div>
		</div>

		<div class="card chat">
			{#if selectedTicket}
				{@const t = selectedTicket}
				<div class="ch">
					<div class="min-w-0">
						<h3>{t.subject}</h3>
						<span class="s"><span title={t.studentEmail}>{t.studentName ?? 'Unknown'}</span> · <span class="badge {roleTone(t.ownerRole)}">{roleLabel(t.ownerRole)}</span></span>
					</div>
					<label class="fld stsel">
						<span>Status</span>
						<select value={t.status} disabled={updatingStatus} onchange={(e) => updateStatus((e.currentTarget as HTMLSelectElement).value as TicketStatus)} aria-label="Ticket status">
							<option value="open">Open</option>
							<option value="in_progress">In progress</option>
							<option value="resolved">Resolved</option>
							<option value="closed">Closed</option>
						</select>
					</label>
				</div>

				<div class="msgs" bind:this={chatContainer}>
					{#each t.messages as msg (msg.id)}
						<div class="msg {isMine(msg) ? 'me' : 'bot'}">
							<b class="mt {isAria(msg) ? 'aria' : ''}">{senderLabel(msg)} · {msgTime(msg.sentAt)}</b>{msg.body}
						</div>
					{:else}
						<p class="s">No messages yet.</p>
					{/each}
				</div>

				{#if t.status === 'closed'}
					<p class="pnote closed">This ticket is closed. Set it back to Open to reply.</p>
				{:else}
					<div class="compose">
						<input bind:value={replyBody} onkeydown={handleReplyKeydown} placeholder="Type your reply…" aria-label="Reply" disabled={sendingReply} />
						<button type="button" class="btn primary" onclick={sendReply} disabled={!replyBody.trim() || sendingReply}><ChevronRight size={15} />{sendingReply ? 'Sending…' : 'Send'}</button>
					</div>
					<p class="s enter">Press Enter to send</p>
				{/if}
			{:else}
				<div class="nochat">
					<b>{tickets.length ? 'No ticket matches these filters' : 'No tickets yet'}</b>
					<span class="s">{tickets.length ? 'Pick another status or clear the search.' : 'Questions sent from the Help page show up here.'}</span>
				</div>
			{/if}
		</div>
	</div>
</div>

<style>
	.inbox {
		display: grid;
		grid-template-columns: 340px minmax(0, 1fr);
		gap: 16px;
		align-items: start;
	}
	.inbox .card {
		min-width: 0;
	}
	.tkfind {
		display: flex;
		margin-bottom: 10px;
	}
	.tkfind input,
	.stsel select {
		font: inherit;
		font-size: 13px;
		border: 1px solid var(--line2);
		border-radius: 10px;
		padding: 9px 12px;
		background-color: var(--card);
		color: var(--text);
		min-height: 38px;
		width: 100%;
	}
	.tkfind input {
		padding-left: 36px;
	}
	.tkfind input:focus,
	.stsel select:focus,
	.tkcap select:focus-visible {
		outline: 2px solid #f9a8d4;
		border-color: var(--pink);
	}
	.tkcap {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 8px;
		margin: 2px 0 6px;
		font-size: 12px;
		color: var(--muted);
	}
	.tkcap select {
		font: inherit;
		font-size: 12px;
		font-weight: 600;
		color: var(--text2);
		border: 1px solid transparent;
		border-radius: 8px;
		background-color: transparent;
		padding: 4px 22px 4px 8px;
		min-height: 30px;
		cursor: pointer;
	}
	.tkcap select:hover {
		border-color: var(--line2);
	}
	/* status filter: one segmented row (preview .inbox .dseg) */
	.dseg {
		display: flex;
		width: 100%;
		border: 1px solid var(--line);
		border-radius: 10px;
		overflow: hidden;
		margin: 0 0 6px;
		background: var(--card);
	}
	.dseg button {
		flex: 1;
		border: 0;
		border-left: 1px solid var(--line);
		background: none;
		padding: 7px 6px;
		font-size: 12px;
		color: var(--text2);
		cursor: pointer;
		white-space: nowrap;
	}
	.dseg button:first-child {
		border-left: 0;
	}
	.dseg button:hover {
		background: var(--soft);
	}
	.dseg button.on {
		background: var(--sel);
		color: var(--pink);
		font-weight: 600;
	}
	.tkrows {
		max-height: 640px;
		overflow-y: auto;
		margin: 0 -4px;
		padding: 0 4px;
	}
	.tkrow {
		display: flex;
		gap: 10px;
		align-items: center;
		width: 100%;
		text-align: left;
		font: inherit;
		color: inherit;
		background: none;
		border: 1px solid transparent;
		border-radius: 10px;
		padding: 9px;
		cursor: pointer;
	}
	.tkrow:hover {
		background: var(--hover);
	}
	.tkrow.on {
		background: var(--sel);
		border-color: color-mix(in srgb, var(--pink) 30%, transparent);
	}
	.tkrow:focus-visible {
		outline: 2px solid #f472b6;
		outline-offset: -2px;
	}
	.tkt {
		flex: 1;
		min-width: 0;
	}
	.tkt b {
		display: flex;
		gap: 6px;
		align-items: center;
		font-size: 13px;
		color: var(--text);
	}
	.tkt .subj {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.tkt small,
	.tkm small {
		display: block;
		color: var(--muted);
		font-size: 12px;
	}
	.tkm {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 3px;
		flex-shrink: 0;
	}
	.cnt {
		background: var(--pink);
		color: #fff;
		border-radius: 999px;
		font-size: 11px;
		padding: 0 6px;
		line-height: 17px;
		flex-shrink: 0;
	}
	.chat {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.chat .ch {
		align-items: flex-start;
		margin-bottom: 4px;
	}
	.chat .ch h3 {
		overflow-wrap: anywhere;
	}
	.chat .ch .s {
		display: block;
		margin-top: 2px;
	}
	.stsel {
		min-width: 150px;
		flex-shrink: 0;
	}
	.stsel > span {
		font-size: 11px;
	}
	.msgs {
		display: flex;
		flex-direction: column;
		gap: 10px;
		max-height: min(560px, 60vh);
		overflow-y: auto;
	}
	.msgs .msg {
		display: block;
		max-width: 80%;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		color: var(--text);
	}
	.msgs .msg.bot {
		align-self: flex-start;
	}
	.msgs .msg.me {
		align-self: flex-end;
		color: #fff;
	}
	.mt {
		display: block;
		font-size: 11px;
		white-space: normal;
	}
	.mt.aria {
		color: var(--pink);
	}
	.msg.me .mt {
		color: #fde7f3;
	}
	.compose input {
		min-width: 0;
		min-height: 38px;
	}
	.compose input:focus {
		outline: 2px solid #f9a8d4;
		border-color: var(--pink);
	}
	.enter {
		margin: 0;
	}
	.closed {
		text-align: center;
	}
	.nochat {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 4px;
		text-align: center;
		padding: 48px 16px;
	}
	.nochat b {
		color: var(--text);
	}
	@media (max-width: 900px) {
		.inbox {
			grid-template-columns: 1fr;
		}
		.tkrows {
			max-height: 420px;
		}
	}
	@media (max-width: 599px) {
		.dseg {
			overflow-x: auto;
			scrollbar-width: none;
		}
		.dseg::-webkit-scrollbar {
			display: none;
		}
		.dseg button {
			flex-shrink: 0;
			min-height: 36px;
		}
		.chat .ch {
			flex-wrap: wrap;
		}
		.stsel {
			min-width: 0;
			flex: 0 1 150px;
		}
		.msgs .msg {
			max-width: 90%;
		}
		.tkcap select {
			min-height: 36px;
		}
	}
</style>
