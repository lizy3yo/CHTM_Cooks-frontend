<!--
  HelpPage
  One Help page for custodians, instructors and students (preview PAGES.help):
  common questions with a search box, chat with ARIA or a person, and the
  guided tour. Each role keeps its own questions.
-->
<script lang="ts">
	import '$lib/styles/redesign.css';
	import { Search, RotateCcw } from 'lucide-svelte';

	type HelpRole = 'custodian' | 'instructor' | 'student';
	let { role }: { role: HelpRole } = $props();
	import { onMount, onDestroy, tick } from 'svelte';
	import { toastStore } from '$lib/stores/toast';
	import { subscribeToTopic } from '$lib/api/realtime';
	import { peekSupportTickets, plainReply, rememberSupportTickets } from '$lib/api/supportTickets';
	import { recallView, rememberView } from '$lib/stores/viewMemory.svelte';
	import { user } from '$lib/stores/auth';
	import { requestTour, resetOnboarding } from '$lib/stores/onboarding';
	import {
		MessageCircle,
		HelpCircle,
		ChevronDown,
		ChevronUp,
		Send,
		LoaderCircle,
		X,
		SquarePen,
		Trash2,
		Bot,
		UserRound
	} from 'lucide-svelte';

	// ─── Types ────────────────────────────────────────────────────────────────

	type TicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

	interface ChatEntry {
		id: string;
		sender: 'student' | 'instructor' | 'custodian' | 'superadmin';
		senderId: string;
		senderName: string;
		body: string;
		sentAt: string;
	}

	interface Ticket {
		id: string;
		studentId: string;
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

	type PageTab = 'faq' | 'chat';
	const saved = recallView<{ activeTab: PageTab }>();
	let activeTab = $state<PageTab>(saved.activeTab ?? 'faq');
	rememberView(() => ({ activeTab }));
	let openFaqIndex = $state<number | null>(null);

	// First render (server and hydration): start from the server seed of the
	// same read loadTickets() makes (non-closed tickets only), e.g. for the unread badge.
	const initialTickets = peekSupportTickets<{ tickets?: Ticket[] }>();
	let tickets = $state<Ticket[]>(
		(initialTickets?.tickets ?? []).filter((t) => t.status !== 'closed')
	);
	let loadingTickets = $state(false);
	// A list (even an empty one) is on screen: refreshes happen quietly, and the
	// "Loading" placeholder is only for the very first read.
	let ticketsKnown = $state(initialTickets !== null);
	let selectedTicket = $state<Ticket | null>(null);

	let messageInput = $state('');
	let sendingMessage = $state(false);
	let ariaThinking = $state(false); // ARIA is generating a reply

	/** Stops listening for new support messages. */
	let stopListening: (() => void) | null = null;
	let chatContainer = $state<HTMLDivElement | null>(null);
	let inputEl = $state<HTMLInputElement | null>(null);

	// ─── FAQ Data ─────────────────────────────────────────────────────────────

	const FAQS: Record<HelpRole, { question: string; answer: string }[]> = {
		custodian: [
			{ question: "How do I process an approved borrow request?", answer: "Open Requests. Under Being prepared, click the request, pack the equipment and press Ready for pickup. The student is told." },
			{ question: "How do I confirm a return?", answer: "Under Currently borrowed, press Confirm return. Check each piece of equipment as Good, Damaged or Missing, then press Complete return." },
			{ question: "What happens when equipment comes back damaged?", answer: "Mark it as damaged in the return check. A replacement case opens for the student under Requests, in Unresolved equipment." },
			{ question: "How do I lend equipment without a request?", answer: "Go to Walk-ins and press Process walk-in. Pick the borrower, add the equipment and set the return time." },
			{ question: "How do I fix a wrong count?", answer: "Open the equipment in Inventory and press Adjust count. Give a reason so the change shows in the history." },
			{ question: "How do I contact support?", answer: "Open Chat support on this page. ARIA answers right away, and you can press Message a person to reach the support team in the same conversation." }
		],
		instructor: [
			{ question: "How do I approve or decline a request?", answer: "Open Requests. Under Under review, click the request to see the student, the equipment and the dates, then press Approve or Decline. Approved requests go to the custodian to prepare." },
			{ question: "What does the student see when I decline?", answer: "You pick a reason when you decline. The student sees it in My Requests, so they can fix the request and send it again." },
			{ question: "Can I see which students are borrowing equipment now?", answer: "Yes. Requests, under Currently borrowed, lists the equipment your classes have out, with overdue returns marked in red." },
			{ question: "What happens when a student loses or damages equipment?", answer: "The custodian marks it as missing or damaged in the return check. The student must replace it and faces disciplinary action. You are notified." },
			{ question: "Can I change a request after approving it?", answer: "Not from your side. Ask the custodian, or message the support team from Chat support, if something needs correcting." },
			{ question: "Where are the requests I approved before?", answer: "Open History. Request logs list every request with who approved or declined it and when." },
			{ question: "How do I contact support?", answer: "Open Chat support on this page. ARIA answers right away, and you can press Message a person to reach the support team in the same conversation." }
		],
		student: [
			{ question: "How do I borrow equipment?", answer: "Open Equipment Catalog, add the equipment you need, then send it from Request Equipment. Your instructor approves it first, then the custodian prepares it for pickup." },
			{ question: "How long can I borrow equipment?", answer: "You choose the pickup and return dates when you send the request. Return everything by the return date; ask your instructor early if you need more time." },
			{ question: "What happens if I lose or damage equipment?", answer: "The custodian marks it as missing or damaged when you return it. You must replace it, you face disciplinary action, and you cannot borrow again until it is settled." },
			{ question: "How do I return borrowed equipment?", answer: "Bring all the equipment to the custodian desk. The custodian checks each piece and confirms the return." },
			{ question: "Why was my request declined?", answer: "Your instructor or the custodian gives a reason, such as not enough pieces, wrong dates, or not being in the class. Open My Requests to read it." },
			{ question: "Can I cancel a request?", answer: "Yes, while it is still under review. Open My Requests and press Cancel. Once it is approved it can no longer be cancelled." },
			{ question: "What is a class code and why do I need one?", answer: "A class code links your request to your lab class and instructor. You need to be in a class to borrow. Ask your instructor if your class is missing." },
			{ question: "How do I contact support?", answer: "Open Chat support on this page. ARIA answers right away, and you can press Message a person to reach the support team in the same conversation." }
		]
	};
	const faqs = $derived(FAQS[role]);

	const QUICK: Record<HelpRole, string[]> = {
		custodian: [
			'How do I release equipment?',
			'Confirm a return',
			'Flag damaged equipment',
			'View inventory'
		],
		instructor: [
			'How do I approve a request?',
			'View borrowed equipment',
			'Request approval history'
		],
		student: [
			'How do I borrow equipment?',
			'Check my request status',
			'Equipment return process',
			'What is a class code?'
		]
	};
	const quickQuestions = $derived(QUICK[role]);

	// ─── Helpers ─────────────────────────────────────────────────────────────

	function statusLabel(s: TicketStatus): string {
		return (
			{ open: 'Open', in_progress: 'In Progress', resolved: 'Resolved', closed: 'Closed' }[s] ?? s
		);
	}

	function statusBadgeColor(s: TicketStatus): string {
		return (
			{
				open: 'bg-blue-500',
				in_progress: 'bg-yellow-500',
				resolved: 'bg-green-500',
				closed: 'bg-gray-400'
			}[s] ?? 'bg-gray-400'
		);
	}

	function statusTextColor(s: TicketStatus): string {
		return (
			{
				open: 'bg-blue-100 text-blue-700',
				in_progress: 'bg-yellow-100 text-yellow-700',
				resolved: 'bg-green-100 text-green-700',
				closed: 'bg-gray-100 text-gray-500'
			}[s] ?? 'bg-gray-100 text-gray-500'
		);
	}

	function formatTime(iso: string): string {
		return new Date(iso).toLocaleString('en-US', {
			hour: 'numeric',
			minute: '2-digit',
			hour12: true
		});
	}

	function formatDate(iso: string): string {
		return new Date(iso).toLocaleString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric',
			hour: 'numeric',
			minute: '2-digit'
		});
	}

	function ticketCode(index: number): string {
		return `TKT-${String(tickets.length - index).padStart(5, '0')}`;
	}

	/** True if the last reply in this ticket was from a human (superadmin), not ARIA */
	function hasHumanReplied(ticket: Ticket): boolean {
		const lastAdmin = [...ticket.messages].reverse().find((m) => m.sender === 'superadmin');
		return lastAdmin ? lastAdmin.senderName !== 'ARIA' : false;
	}

	/** Opened with "Message a person": the support team answers, not ARIA. */
	const PERSON_SUBJECT = 'Direct support request';
	const wantsPerson = (ticket: Ticket) => ticket.subject === PERSON_SUBJECT;

	/** The open chat is being read, so nothing in it stays "new". */
	async function markOpenRead() {
		const open = selectedTicket;
		if (!open || !(open.unreadByStudent > 0)) return;
		selectedTicket = { ...open, unreadByStudent: 0 };
		tickets = tickets.map((t) => (t.id === open.id ? { ...t, unreadByStudent: 0 } : t));
		await fetch(`/api/support?ticketId=${open.id}`, {
			method: 'PATCH',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ markRead: true })
		}).catch(() => {});
	}

	const firstName = $derived($user?.firstName ?? 'there');

	async function scrollToBottom() {
		await tick();
		if (chatContainer) chatContainer.scrollTop = chatContainer.scrollHeight;
	}

	function resetToWelcome() {
		selectedTicket = null;
		messageInput = '';
		tick().then(() => inputEl?.focus());
	}

	/**
	 * Bypass ARIA and open a direct conversation with the support team.
	 * Creates a ticket with a human-handoff flag so the ai-reply endpoint skips ARIA.
	 */
	async function messageHuman() {
		if (sendingMessage) return;
		sendingMessage = true;
		try {
			const res = await fetch('/api/support', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					subject: PERSON_SUBJECT,
					message: 'I would like to speak with a support agent directly.'
				})
			});
			if (!res.ok) {
				const e = await res.json();
				throw new Error(e.error ?? 'Failed');
			}
			const ticket: Ticket = await res.json();
			tickets = [ticket, ...tickets];
			selectedTicket = ticket;
			await scrollToBottom();
			tick().then(() => inputEl?.focus());
		} catch (err: unknown) {
			toastStore.error(err instanceof Error ? err.message : 'Failed to connect to support.');
		} finally {
			sendingMessage = false;
		}
	}

	// ─── API calls ────────────────────────────────────────────────────────────

	async function loadTickets() {
		loadingTickets = true;
		try {
			const res = await fetch('/api/support');
			if (!res.ok) throw new Error();
			const data = await res.json();
			rememberSupportTickets(data);
			ticketsKnown = true;
			// Only show non-closed tickets in the user's list
			tickets = (data.tickets ?? []).filter((t: Ticket) => t.status !== 'closed');
			if (selectedTicket) {
				const fresh = tickets.find((t) => t.id === selectedTicket!.id);
				if (fresh) {
					selectedTicket = fresh;
					void markOpenRead();
				}
				else if (selectedTicket.status === 'closed') selectedTicket = null;
			}
		} catch {
			toastStore.error('Could not load your support tickets. Please try again.');
		} finally {
			loadingTickets = false;
		}
	}

	/**
	 * Close a ticket from the user's side.
	 * Sets status to 'closed' — the ticket remains visible to the superadmin.
	 */
	async function closeTicket(e: MouseEvent, ticket: Ticket) {
		e.stopPropagation();
		try {
			const res = await fetch(`/api/support?ticketId=${ticket.id}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ status: 'closed' })
			});
			if (!res.ok) throw new Error();
			// Remove from local list immediately
			tickets = tickets.filter((t) => t.id !== ticket.id);
			if (selectedTicket?.id === ticket.id) selectedTicket = null;
		} catch {
			toastStore.error('Failed to close the conversation. Please try again.');
		}
	}

	async function openTicket(ticket: Ticket) {
		selectedTicket = ticket;
		messageInput = '';
		await markOpenRead();
		await scrollToBottom();
		tick().then(() => inputEl?.focus());
	}

	/**
	 * Unified send:
	 * - No ticket open → create ticket, then ask ARIA
	 * - Ticket open → reply to ticket, then ask ARIA (unless human has taken over)
	 */
	async function sendMessage(text?: string) {
		const msgText = (text ?? messageInput).trim();
		if (!msgText || sendingMessage) return;
		messageInput = '';
		sendingMessage = true;

		try {
			let ticket = selectedTicket;

			if (!ticket) {
				// Step 1: Create the ticket
				const res = await fetch('/api/support', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ subject: msgText.slice(0, 80), message: msgText })
				});
				if (!res.ok) {
					const e = await res.json();
					throw new Error(e.error ?? 'Failed to create ticket');
				}
				ticket = await res.json();
				tickets = [ticket!, ...tickets];
				selectedTicket = ticket;
				await scrollToBottom();
			} else {
				// Step 1: Append user message to existing ticket
				const res = await fetch(`/api/support?ticketId=${ticket.id}`, {
					method: 'PATCH',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ message: msgText })
				});
				if (!res.ok) throw new Error('Failed to send message');
				const updated: Ticket = await res.json();
				selectedTicket = updated;
				ticket = updated;
				tickets = tickets.map((t) => (t.id === updated.id ? updated : t));
				await scrollToBottom();
			}

			sendingMessage = false;

			// Step 2: Ask ARIA to reply (only if no human has taken over)
			if (!hasHumanReplied(ticket!) && !wantsPerson(ticket!)) {
				ariaThinking = true;
				await scrollToBottom();
				try {
					const aiRes = await fetch('/api/support/ai-reply', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({ ticketId: ticket!.id })
					});
					if (aiRes.ok) {
						const data = await aiRes.json();
						if (data.ticket) {
							if (selectedTicket?.id === data.ticket.id) selectedTicket = data.ticket;
							tickets = tickets.map((t) => (t.id === data.ticket.id ? data.ticket : t));
							void markOpenRead();
						}
					}
				} catch {
					/* ARIA failure is non-fatal */
				} finally {
					ariaThinking = false;
					await scrollToBottom();
				}
			}
		} catch (err: unknown) {
			toastStore.error(err instanceof Error ? err.message : 'Failed to send message.');
			messageInput = msgText;
			sendingMessage = false;
		}

		tick().then(() => inputEl?.focus());
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			sendMessage();
		}
	}

	onMount(() => {
		loadTickets();
		// The shared live connection says when a ticket changed.
		stopListening = subscribeToTopic('support_change', (reason) => {
			if (reason === 'change') loadTickets();
		});
	});
	onDestroy(() => {
		stopListening?.();
	});
	$effect(() => {
		if (selectedTicket?.messages) scrollToBottom();
	});

	const totalUnread = $derived(tickets.reduce((sum, t) => sum + (t.unreadByStudent ?? 0), 0));
	const mobileShowRight = $derived(selectedTicket !== null);
	const canSend = $derived(messageInput.trim().length > 0 && !sendingMessage && !ariaThinking);
	const isClosed = $derived(
		selectedTicket?.status === 'resolved' || selectedTicket?.status === 'closed'
	);

	let faqQuery = $state('');
	const shownFaqs = $derived(
		faqQuery.trim()
			? faqs.filter((f) => (f.question + ' ' + f.answer).toLowerCase().includes(faqQuery.trim().toLowerCase()))
			: faqs
	);
	const TICKET_TONE: Record<TicketStatus, string> = { open: 't-blue', in_progress: 't-amber', resolved: 't-green', closed: 't-gray' };
	function resetTour() {
		if (!$user?.id) return;
		resetOnboarding(role, $user.id);
		toastStore.success('The welcome tour will show again next time you open your dashboard.', 'Tour reset');
	}
</script>

<div class="rd w-full min-w-0">
	<div class="top">
		<div>
			<h1>Help and support</h1>
			<p class="sub">Answers to common questions, or chat with support.</p>
		</div>
		<div class="acts">
			<button type="button" class="btn" onclick={resetTour} title="Show the tour again next time you open your dashboard"><RotateCcw size={16} />Reset tour</button>
			<button type="button" class="btn primary" onclick={() => requestTour(role)}><HelpCircle size={16} />Take the guided tour</button>
		</div>
	</div>

	<div class="tabs" role="tablist" aria-label="Help tabs">
		<button type="button" role="tab" class={activeTab === 'faq' ? 'on' : ''} aria-selected={activeTab === 'faq'} onclick={() => (activeTab = 'faq')}>Common questions</button>
		<button type="button" role="tab" class={activeTab === 'chat' ? 'on' : ''} aria-selected={activeTab === 'chat'} onclick={() => (activeTab = 'chat')}>Chat support{#if totalUnread > 0}<span class="n">{totalUnread > 99 ? '99+' : totalUnread}</span>{/if}</button>
	</div>

	{#if activeTab === 'faq'}
		<div class="card">
			<label class="search" style="margin-bottom:8px"><Search size={16} /><input type="search" placeholder="Search help" bind:value={faqQuery} aria-label="Search help" style="width:100%;padding:9px 12px 9px 36px;border:1px solid var(--line2);border-radius:10px;font:inherit;font-size:13px;background:var(--card);color:var(--text)" /></label>
			{#each shownFaqs as faq (faq.question)}
				<details class="faq"><summary>{faq.question}<ChevronDown size={16} /></summary><p>{faq.answer}</p></details>
			{:else}
				<p class="pnote" style="padding:14px 4px">Nothing matches “{faqQuery}”. Try other words, or ask in Chat support.</p>
			{/each}
			<p class="s" style="margin:12px 4px 0">Can't find your answer? <button type="button" class="link" onclick={() => (activeTab = 'chat')}>Ask in Chat support</button></p>
		</div>
	{:else}
		<div class="two" style="grid-template-columns:280px 1fr">
			<div class="card" class:hide-sm={mobileShowRight}>
				<div class="ch"><h3>Conversations</h3><button type="button" class="btn sm" onclick={resetToWelcome}><SquarePen size={14} />New chat</button></div>
				{#if loadingTickets && !ticketsKnown}
					<p class="pnote">Loading…</p>
				{:else if tickets.length === 0}
					<p class="pnote">No conversations yet. Ask ARIA anything to start one.</p>
				{:else}
					{#each tickets as ticket, i (ticket.id)}
						<div class="srow" class:on={selectedTicket?.id === ticket.id} role="button" tabindex="0" style="cursor:pointer" onclick={() => openTicket(ticket)} onkeydown={(e) => e.key === 'Enter' && openTicket(ticket)}>
							<div style="min-width:0;flex:1">
								<span class="b" style="display:block">{ticketCode(i)}{#if ticket.unreadByStudent > 0}<span class="badge t-pink" style="margin-left:6px">{ticket.unreadByStudent} new</span>{/if}</span>
								<span class="s" style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">{ticket.messages.length > 0 ? ticket.messages[ticket.messages.length - 1].body : ticket.subject}</span>
							</div>
							<span class="badge {TICKET_TONE[ticket.status]}">{statusLabel(ticket.status)}</span>
							<button type="button" class="ib" aria-label="Close conversation" onclick={(e) => closeTicket(e, ticket)}><Trash2 size={13} /></button>
						</div>
					{/each}
				{/if}
			</div>

			<div class="card chat" style="min-height:460px">
				{#if selectedTicket}
					<div class="ch">
						<div style="min-width:0">
							<h3 style="display:flex;gap:8px;align-items:center">{ticketCode(tickets.findIndex((t) => t.id === selectedTicket!.id))}<span class="badge {TICKET_TONE[selectedTicket.status]}">{statusLabel(selectedTicket.status)}</span></h3>
							<span class="s">{selectedTicket.subject}</span>
						</div>
						<span style="display:flex;gap:6px">
							{#if !hasHumanReplied(selectedTicket) && !isClosed}<button type="button" class="btn sm" onclick={messageHuman} disabled={sendingMessage || ariaThinking}><UserRound size={14} />Message a person</button>{/if}
							<button type="button" class="ib" aria-label="Back to new chat" onclick={resetToWelcome}><X size={16} /></button>
						</span>
					</div>
					<div bind:this={chatContainer} class="chat" style="flex:1;overflow-y:auto;max-height:420px;padding-right:4px">
						{#each selectedTicket.messages as msg (msg.id)}
							{@const isMe = msg.sender === role}
							{@const isAria = msg.sender === 'superadmin' && msg.senderName === 'ARIA'}
							<div class="msg {isMe ? 'me' : 'bot'}">
								{#if !isMe}<b style="display:block;font-size:11px;margin-bottom:2px;color:{isAria ? 'var(--pink)' : 'var(--text2)'}">{isAria ? 'ARIA · AI assistant' : 'Support team'}</b>{/if}
								<span style="white-space:pre-wrap">{msg.senderName === 'ARIA' ? plainReply(msg.body) : msg.body}</span>
								<small style="display:block;opacity:.7;font-size:11px;margin-top:4px">{formatTime(msg.sentAt)}</small>
							</div>
						{/each}
						{#if ariaThinking}<div class="msg bot"><b style="display:block;font-size:11px;color:var(--pink)">ARIA · AI assistant</b>Thinking…</div>{/if}
						{#if isClosed}<p class="pnote" style="text-align:center">This conversation is {selectedTicket.status}. Start a new chat if you need more help.</p>{/if}
					</div>
					{#if !isClosed}<p class="s" style="margin:0">{hasHumanReplied(selectedTicket) ? 'You are chatting with the support team.' : wantsPerson(selectedTicket) ? 'The support team will answer you here.' : 'ARIA is answering. A person can take over at any time.'}</p>{/if}
					<div class="compose">
						<input bind:this={inputEl} bind:value={messageInput} onkeydown={handleKeydown} placeholder={isClosed ? 'This conversation is closed' : 'Type your message…'} disabled={isClosed || sendingMessage || ariaThinking} aria-label="Message" />
						<button type="button" class="btn primary" onclick={() => sendMessage()} disabled={!canSend || isClosed}>{#if sendingMessage || ariaThinking}<LoaderCircle size={15} class="animate-spin" />{:else}<Send size={15} />{/if}Send</button>
					</div>
				{:else}
					<div class="msg bot">Hi, {firstName} 👋 I'm ARIA. Ask me anything about the app, or message a person.</div>
					<div class="chips">
						{#each quickQuestions as q (q)}<button type="button" class="btn sm" onclick={() => sendMessage(q)} disabled={sendingMessage}>{q}</button>{/each}
					</div>
					<div class="compose">
						<input bind:this={inputEl} bind:value={messageInput} onkeydown={handleKeydown} placeholder="Message ARIA…" disabled={sendingMessage} aria-label="Message ARIA" />
						<button type="button" class="btn primary" onclick={() => sendMessage()} disabled={!canSend}>{#if sendingMessage}<LoaderCircle size={15} class="animate-spin" />{:else}<Send size={15} />{/if}Send</button>
					</div>
					<p class="s" style="margin:0">Press Enter to send · <button type="button" class="link" onclick={messageHuman} disabled={sendingMessage}>Message a person</button></p>
				{/if}
			</div>
		</div>
	{/if}
</div>
