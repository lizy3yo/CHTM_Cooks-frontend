<!--
  TimeRange
  Pickup and return time in one field; clicking a side opens a clock face, like
  the time pickers on phones: tap a number or drag the hand. The lab day runs
  8:00 AM to 5:00 PM, so each hour is on the face once and no AM/PM switch is
  needed; 6 and 7 are closed. Setting the pickup moves on to the return, which
  offers only the hours after it, and the ring between the two is the time the
  student has the equipment.
  Styles: request.css (.trange…).
-->
<script lang="ts">
	import { tick } from 'svelte';
	import { ArrowRight, ChevronDown, Clock } from 'lucide-svelte';

	interface Props {
		/** HH:MM, 24-hour. */
		pickup: string;
		back: string;
		pickupError?: string;
		backError?: string;
	}
	let { pickup = $bindable(), back = $bindable(), pickupError = '', backError = '' }: Props = $props();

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
	let open = $state<Side | null>(null);
	/** The hour under the finger while the hand is being dragged. */
	let drag = $state<number | null>(null);
	let root = $state<HTMLElement | null>(null);
	let panel = $state<HTMLElement | null>(null);
	let face = $state<HTMLElement | null>(null);

	const allowed = (h: number) => (open === 'back' ? h >= hourOf(pickup) + 1 && h <= CLOSE : h >= OPEN && h < CLOSE);
	const current = $derived(drag ?? hourOf(open === 'back' ? back : pickup));
	const from = $derived(open === 'pickup' ? current : hourOf(pickup));
	const to = $derived(open === 'back' ? current : Math.max(hourOf(back), from + 1));
	const length = $derived(hourOf(back) - hourOf(pickup));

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
		drag = hourAt(e) ?? hourOf(open === 'back' ? back : pickup);
	}
	function onMove(e: PointerEvent) {
		if (drag === null) return;
		drag = hourAt(e) ?? drag;
	}
	function onUp(e: PointerEvent) {
		if (drag === null) return;
		const h = hourAt(e);
		const moved = drag !== hourOf(open === 'back' ? back : pickup);
		const last = drag;
		drag = null;
		// Letting go on the centre or a closed hour keeps the last hour passed.
		if (h !== null || moved) set(last);
	}

	function set(h: number) {
		if (!allowed(h)) return;
		if (open === 'pickup') {
			pickup = value(h);
			// Keep the return when it still fits; otherwise the next hour.
			if (hourOf(back) < h + 1) back = value(h + 1);
			void show('back');
		} else back = value(h);
	}

	async function show(side: Side | null) {
		const was = open;
		open = side;
		drag = null;
		await tick();
		if (side) {
			if (!was) panel?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
			face?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
		} else if (was) root?.querySelector<HTMLElement>(was === 'pickup' ? '#borrowTimeBtn' : '#returnTimeBtn')?.focus({ preventScroll: true });
	}

	function onKey(e: KeyboardEvent) {
		if (!open) return;
		if (e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			void show(null);
			return;
		}
		const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
		if (!step || !face?.contains(document.activeElement)) return;
		e.preventDefault();
		const next = Number((document.activeElement as HTMLElement).dataset.hour) + step;
		if (allowed(next)) face.querySelector<HTMLElement>(`[data-hour="${next}"]`)?.focus();
	}

	function onOutside(e: PointerEvent) {
		if (open && root && !root.contains(e.target as Node)) open = null;
	}

	/** The first-login tour watches these two buttons for a changed value. */
	function exposeValue(node: HTMLElement, v: string) {
		const put = (next: string) => ((node as HTMLElement & { value?: string }).value = next);
		put(v);
		return { update: put };
	}
</script>

<svelte:window onpointerdown={onOutside} />

{#snippet side(id: string, which: Side, label: string, time: string, bad: string)}
	<button
		type="button"
		{id}
		class="trside"
		class:on={open === which}
		class:bad={!!bad}
		aria-expanded={open === which}
		aria-label="{label} time: {full(time)}"
		onclick={() => void show(open === which ? null : which)}
		use:exposeValue={time}
	>
		<small>{label}</small>
		<b>{full(time)}</b>
		<ChevronDown size={16} class="trchev" />
	</button>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="trange" bind:this={root} onkeydown={onKey}>
	<div class="trfield" class:open={!!open}>
		{@render side('borrowTimeBtn', 'pickup', 'Pickup', open === 'pickup' && drag !== null ? value(drag) : pickup, pickupError)}
		<span class="trarrow" aria-hidden="true"><ArrowRight size={15} /></span>
		{@render side('returnTimeBtn', 'back', 'Return', open === 'back' && drag !== null ? value(drag) : back, backError)}
	</div>

	{#if open}
		<div class="trpanel" bind:this={panel}>
			<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
			<div
				class="trface"
				class:dragging={drag !== null}
				bind:this={face}
				role="group"
				aria-label={open === 'pickup' ? 'Pickup hour' : 'Return hour'}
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
						onclick={(e) => e.detail === 0 && set(h)}
					>
						{h % 12 || 12}
					</button>
				{/each}
			</div>
			<div class="trinfo">
				<h5>{open === 'pickup' ? 'Set the pickup time' : 'Set the return time'}</h5>
				<p>Tap a number or drag the hand. The lab desk is open 8:00 AM to 5:00 PM.</p>
				<button type="button" class="btn primary sm" onclick={() => void show(null)}>Done</button>
			</div>
		</div>
	{/if}

	<p class="tnote"><Clock size={14} /><span>You have it for <b>{hours(length)}</b>, returned the same day.</span></p>
	{#if pickupError}<p class="req-err">{pickupError}</p>{/if}
	{#if backError}<p class="req-err">{backError}</p>{/if}
</div>
