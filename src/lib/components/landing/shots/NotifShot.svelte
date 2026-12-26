<!--
  The bell's notification list as the app draws it (shell/AppTopNav.svelte):
  the header with "See all" and unread rows with the sender's initial. The
  styles are the top nav's own (copied, since they are scoped there). The
  titles and messages are the ones NotificationService sends.
-->
<script lang="ts">
	const rows = [
		{ who: 'M', title: 'Ready for pickup (REQ-224)', text: 'Your approved request is ready for pickup.', ago: '5 min ago', unread: true },
		{ who: 'A', title: 'Instructor approved request (REQ-224)', text: 'Your request has been approved and will be prepared for pickup.', ago: '2 h ago', unread: true },
		{ who: 'J', title: 'Request submitted (REQ-224)', text: 'Your borrow request has been submitted and is now pending instructor review.', ago: '1 d ago', unread: false }
	];
</script>

<div class="rd pop">
	<div class="ph"><b>Notifications</b><span class="all">See all</span></div>
	<div class="list">
		{#each rows as n (n.title)}
			<div class="nrow" class:unread={n.unread}>
				<span class="nav">{n.who}</span>
				<span class="nt"><b>{n.title}</b><small>{n.text}</small><em>{n.ago}</em></span>
				{#if n.unread}<i class="dot"></i>{/if}
			</div>
		{/each}
	</div>
</div>

<style>
	/* From shell/AppTopNav.svelte (.pop.notif), without the dropdown positioning. */
	.pop { background: var(--card); border: 1px solid var(--line); border-radius: 14px; box-shadow: 0 12px 32px rgba(15, 23, 42, 0.12); }
	.ph { display: flex; justify-content: space-between; align-items: center; padding: 12px 16px; border-bottom: 1px solid var(--line); }
	.ph .all { color: var(--pink); font-size: 13px; font-weight: 600; }
	.list { padding: 6px 0; }
	.nrow { width: 100%; display: flex; gap: 11px; align-items: flex-start; text-align: left; padding: 10px 16px; border-left: 3px solid transparent; color: var(--text); }
	.nrow.unread { border-left-color: var(--pink); background: color-mix(in srgb, var(--sel) 60%, transparent); }
	.nav { width: 32px; height: 32px; border-radius: 50%; flex-shrink: 0; display: grid; place-items: center; background: var(--sel); color: var(--pink); font-size: 12px; font-weight: 700; }
	.nt { min-width: 0; flex: 1; }
	.nt b { display: block; font-size: 13.5px; line-height: 1.35; }
	.nt small { display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; color: var(--text2); font-size: 12.5px; margin-top: 2px; }
	.nt em { display: block; font-style: normal; color: var(--muted); font-size: 11.5px; margin-top: 3px; }
	.dot { width: 8px; height: 8px; border-radius: 50%; background: var(--pink); margin-top: 6px; flex-shrink: 0; }
</style>
