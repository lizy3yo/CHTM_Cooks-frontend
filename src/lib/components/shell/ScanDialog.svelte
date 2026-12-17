<script lang="ts">
	/** QR scan for the custodian: request QR codes open the request, item labels open the equipment. */
	import { goto } from '$app/navigation';
	import { toastStore } from '$lib/stores/toast';
	import { borrowRequestsAPI } from '$lib/api/borrowRequests';
	import { statusLabel, statusBadge } from '$lib/utils/statusDisplay';
	import QrScanner from '$lib/components/custodian/QrScanner.svelte';
	import { X, CheckCircle2 } from 'lucide-svelte';

	interface Props {
		open: boolean;
		onclose: () => void;
	}
	let { open, onclose }: Props = $props();

	let result = $state<{ id: string; code: string; studentName: string; status: string } | null>(null);
	let lookingUp = $state(false);

	$effect(() => {
		if (!open) {
			result = null;
			lookingUp = false;
		}
	});

	async function handleScan(rawId: string) {
		const itemMatch = /^CHTM-ITEM:(\d+)$/i.exec(rawId.trim());
		if (itemMatch) {
			onclose();
			goto(`/custodian/inventory?item=${itemMatch[1]}`);
			return;
		}
		lookingUp = true;
		try {
			const res = await borrowRequestsAPI.getById(rawId);
			const studentName = res.student?.fullName ?? `Student ${res.studentId.slice(-6).toUpperCase()}`;
			result = { id: rawId, code: `REQ-${rawId.slice(-6).toUpperCase()}`, studentName, status: res.status };
		} catch {
			toastStore.error('This QR code is not a request from this lab.', 'Scan error');
		} finally {
			lookingUp = false;
		}
	}

	function openRequest() {
		if (!result) return;
		const id = result.id;
		onclose();
		goto(`/custodian/requests?requestId=${id}`);
	}
</script>

{#if open}
	<div class="fixed inset-0 z-[70] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label="Scan a QR code">
		<button type="button" class="fixed inset-0 bg-black/60 backdrop-blur-sm" onclick={onclose} aria-label="Close the scanner" tabindex="-1"></button>
		<div class="relative w-full max-w-sm rounded-t-3xl bg-white shadow-2xl sm:rounded-2xl">
			<div class="flex justify-center pt-3 sm:hidden"><div class="h-1 w-10 rounded-full bg-gray-300"></div></div>
			<div class="flex items-center justify-between px-5 pt-4 pb-2">
				<div>
					<h2 class="text-base font-bold text-gray-900">Scan a QR code</h2>
					<p class="text-xs text-gray-500">Point the camera at a request QR code or an equipment label</p>
				</div>
				<button onclick={onclose} class="flex h-9 w-9 items-center justify-center rounded-full bg-gray-100 text-gray-500 transition-colors hover:bg-gray-200" aria-label="Close">
					<X size={16} />
				</button>
			</div>
			<div class="px-5 pb-6">
				{#if lookingUp}
					<div class="flex flex-col items-center gap-3 py-10">
						<div class="h-10 w-10 animate-spin rounded-full border-4 border-gray-200 border-t-pink-600"></div>
						<p class="text-sm text-gray-500">Looking up the request…</p>
					</div>
				{:else if result}
					<div class="flex flex-col items-center gap-4 py-4">
						<div class="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100"><CheckCircle2 size={32} class="text-emerald-600" /></div>
						<div class="text-center">
							<p class="text-xs font-semibold tracking-widest text-gray-500 uppercase">Request found</p>
							<p class="mt-1 font-mono text-xl font-bold text-gray-900">{result.code}</p>
							<p class="mt-0.5 text-sm text-gray-600">{result.studentName}</p>
							<span class="mt-2 inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold {statusBadge(result.status)}">{statusLabel(result.status)}</span>
						</div>
						<div class="flex w-full gap-3">
							<button onclick={() => (result = null)} class="flex-1 rounded-xl border border-gray-200 bg-white py-3 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50">Scan again</button>
							<button onclick={openRequest} class="flex-1 rounded-xl bg-pink-600 py-3 text-sm font-semibold text-white transition-colors hover:bg-pink-700">Open request</button>
						</div>
					</div>
				{:else}
					<QrScanner onResult={handleScan} />
				{/if}
			</div>
		</div>
	</div>
{/if}
