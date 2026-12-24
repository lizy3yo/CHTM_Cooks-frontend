<!--
  TimeRange
  Pickup and return time in one field; clicking a side opens a pop-up with a
  clock face, like the time pickers on phones: tap a number or drag the hand. The lab day runs
  8:00 AM to 5:00 PM, so each hour is on the face once and no AM/PM switch is
  needed; 6 and 7 are closed. Setting the pickup moves on to the return, which
  offers only the hours after it, and the ring between the two is the time the
  student has the equipment. What is picked stays however the pop-up is closed.
  Styles: request.css (.trange…).
-->
<script lang="ts">
	import { tick } from 'svelte';
	import { ArrowRight, ChevronDown, Clock } from 'lucide-svelte';
	import Dialog from '$lib/components/ui/Dialog.svelte';

	interface Props {
		/** HH:MM, 24-hour. */
		pickup: string;
		back: string;
		/** The chosen day, e.g. "Sat, Dec 26", shown in the pop-up. */
		day?: string;
		pickupError?: string;
		backError?: string;
	}
	let { pickup = $bindable(), back = $bindable(), day = '', pickupError = '', backError = '' }: Props = $props();

	// The lab desk is open 8:00 AM to 5:00 PM.
	const OPEN = 8;
	const CLOSE = 17;
	/** Every number on the face, from 12 clockwise, as the hour of the lab day. */
	const FACE = [12, 13, 14, 15, 16, 17, 6, 7, 8, 9, 10, 11];
	const hourOf = (t: string) => Number(t.slice(0, 2)) + Number(t.slice(3, 5)) / 60;
	const value = (h: number) => `${String(h).padStart(2, '0')}:00`;
	const clock = (h: number) => `${h % 12 || 12}:00 ${h >= 12 ? 'PM' : 'AM'}`;
	const full = (t: string) => `${Number(t.slice(0, 2)) % 12 || 12}:${t.slice(3, 5)} ${Number(t.slice(0, 2)) >= 12 ? 'PM' : 'AM'}`;
	const hours = (n: number) => `${n} ${n === 1 ? 'hour' : 'hours'}`;

	type Side = 'pickup' | 'back';
	let open = $state(false);
	/** The time the clock is setting. */
	let which = $state<Side>('pickup');
	/** The hour under the finger while the hand is being dragged. */
	let drag = $state<number | null>(null);
	let face = $state<HTMLElement | null>(null);

	const allowed = (h: number) => (which === 'back' ? h >= hourOf(pickup) + 1 && h <= CLOSE : h >= OPEN && h < CLOSE);
	const current = $derived(drag ?? hourOf(which === 'back' ? back : pickup));
	const from = $derived(which === 'pickup' ? current : hourOf(pickup));
	const to = $derived(which === 'back' ? current : Math.max(hourOf(back), from + 1));
	const length = $derived(to - from);

	// ── The face: 100 × 100, numbers on a circle of radius 38 ────────────────
	const R = 38;
	const point = (h: number, r = R) => {
		const a = ((h % 12) * Math.PI) / 6;
		return { x: 50 + r * Math.sin(a), y: 50 - r * Math.cos(a) };
	};
	const ring = $derived.by(() => {
		const a = point(from);
		const b = point(to);
		return `M${a.x} ${a.y}A${R} ${R} 0 ${to - from > 6 ? 1 : 0} 1 ${b.x} ${b.y}`;
	});
	const tip = $derived(point(current, R - 8));

	/** The number nearest to the pointer; null on the centre or a closed hour. */
	function hourAt(e: PointerEvent): number | null {
		const box = face!.getBoundingClientRect();
		const x = e.clientX - box.left - box.width / 2;
		const y = e.clientY - box.top - box.height / 2;
		if (Math.hypot(x, y) < box.width * 0.12) return null;
		const slot = (Math.round((Math.atan2(x, -y) * 6) / Math.PI) + 12) % 12;
		const h = FACE[slot];
		return allowed(h) ? h : null;
	}
	function onDown(e: PointerEvent) {
		if (e.button !== 0) return;
		e.preventDefault();
		face!.setPointerCapture(e.pointerId);
		drag = hourAt(e) ?? hourOf(which === 'back' ? back : pickup);
	}
	function onMove(e: PointerEvent) {
		if (drag === null) return;
		drag = hourAt(e) ?? drag;
	}
	function onUp(e: PointerEvent) {
		if (drag === null) return;
		const h = hourAt(e);
		const moved = drag !== hourOf(which === 'back' ? back : pickup);
		const last = drag;
		drag = null;
		// Letting go on the centre or a closed hour keeps the last hour passed.
		if (h !== null || moved) set(last);
	}

	function set(h: number, byKey = false) {
		if (!allowed(h)) return;
		if (which === 'pickup') {
			pickup = value(h);
			// Keep the return when it still fits; otherwise the next hour.
			if (hourOf(back) < h + 1) back = value(h + 1);
			void show('back', byKey);
		} else back = value(h);
	}

	/** Turns the clock to one of the times; by keyboard, moves to its hour too. */
	async function show(side: Side, byKey = false) {
		which = side;
		drag = null;
		open = true;
		if (!byKey) return;
		await tick();
		setTimeout(() => face?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true }));
	}

	/** Arrow keys walk around the clock. */
	function onKey(e: KeyboardEvent) {
		const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
		if (!step) return;
		e.preventDefault();
		e.stopPropagation();
		const next = Number((document.activeElement as HTMLElement).dataset.hour) + step;
		if (allowed(next)) face?.querySelector<HTMLElement>(`[data-hour="${next}"]`)?.focus();
	}

	/** The first-login tour watches these two buttons for a changed value. */
	function exposeValue(node: HTMLElement, v: string) {
		const put = (next: string) => ((node as HTMLElement & { value?: string }).value = next);
		put(v);
		return { update: put };
	}
</script>

{#snippet time(label: string, t: string)}
	<small>{label}</small>
	<b>{full(t)}</b>
{/snippet}

<div class="trange">
	<div class="trfield">
		<button
			type="button"
			id="borrowTimeBtn"
			class="trside"
			class:bad={!!pickupError}
			aria-haspopup="dialog"
			aria-label="Pickup time: {full(pickup)}. Change it"
			onclick={(e) => void show('pickup', e.detail === 0)}
			use:exposeValue={pickup}
		>
			{@render time('Pickup', pickup)}
			<ChevronDown size={16} class="trchev" />
		</button>
		<span class="trarrow" aria-hidden="true"><ArrowRight size={15} /></span>
		<button
			type="button"
			id="returnTimeBtn"
			class="trside"
			class:bad={!!backError}
			aria-haspopup="dialog"
			aria-label="Return time: {full(back)}. Change it"
			onclick={(e) => void show('back', e.detail === 0)}
			use:exposeValue={back}
		>
			{@render time('Return', back)}
			<ChevronDown size={16} class="trchev" />
		</button>
	</div>

	<p class="tnote"><Clock size={14} /><span>You have it for <b>{hours(hourOf(back) - hourOf(pickup))}</b>, returned the same day.</span></p>
	{#if pickupError}<p class="req-err">{pickupError}</p>{/if}
	{#if backError}<p class="req-err">{backError}</p>{/if}
</div>

<Dialog
	{open}
	size="sm"
	title={which === 'pickup' ? 'Set the pickup time' : 'Set the return time'}
	subtitle="{day ? `${day} · ` : ''}Lab open 8 AM to 5 PM"
	onclose={() => (open = false)}
>
	{#snippet icon()}<Clock size={22} />{/snippet}
	<div class="trpick">
		<div class="trfield open" role="group" aria-label="Which time to set">
			<button type="button" class="trside" class:on={which === 'pickup'} aria-pressed={which === 'pickup'} onclick={(e) => void show('pickup', e.detail === 0)}>
				{@render time('Pickup', which === 'pickup' ? value(current) : pickup)}
			</button>
			<span class="trarrow" aria-hidden="true"><ArrowRight size={15} /></span>
			<button type="button" class="trside" class:on={which === 'back'} aria-pressed={which === 'back'} onclick={(e) => void show('back', e.detail === 0)}>
				{@render time('Return', which === 'back' ? value(current) : value(to))}
			</button>
		</div>
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<div
			class="trface"
			class:dragging={drag !== null}
			bind:this={face}
			role="group"
			aria-label={which === 'pickup' ? 'Pickup hour' : 'Return hour'}
			onkeydown={onKey}
			onpointerdown={onDown}
			onpointermove={onMove}
			onpointerup={onUp}
			onpointercancel={() => (drag = null)}
		>
			<svg viewBox="0 0 100 100" aria-hidden="true">
				<path class="trring" d={ring} />
				<line class="trhand" x1="50" y1="50" x2={tip.x} y2={tip.y} />
				<circle class="trdot" cx="50" cy="50" r="2" />
			</svg>
			{#each FACE as h (h)}
				{@const p = point(h)}
				<button
					type="button"
					class="trnum"
					class:on={h === current}
					class:end={h !== current && (h === from || h === to)}
					style="left:{p.x}%;top:{p.y}%"
					data-hour={h}
					disabled={!allowed(h)}
					aria-pressed={h === current}
					aria-label={clock(h)}
					onclick={(e) => e.detail === 0 && set(h, true)}
				>
					{h % 12 || 12}
				</button>
			{/each}
		</div>
		<p class="trhint">Tap a number or drag the hand.</p>
	</div>
	{#snippet note()}<span class="trlen">{hours(length)} with the equipment</span>{/snippet}
	{#snippet footer()}<button type="button" class="btn primary" onclick={() => (open = false)}>Done</button>{/snippet}
</Dialog>
