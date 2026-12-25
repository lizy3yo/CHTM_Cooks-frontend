<!--
  The custodian's "Scan a QR code" dialog right after a scan, as the app draws
  it (shell/ScanDialog.svelte): request found, the student and the status.
  Same Tailwind classes and status colours; sample request.
-->
<script lang="ts">
	import { X, CheckCircle2 } from 'lucide-svelte';
	import { statusBadge, statusLabel } from '$lib/utils/statusDisplay';
</script>

<div class="w-full max-w-sm rounded-2xl bg-white text-left shadow-2xl">
	<div class="flex items-center justify-between px-5 pt-4 pb-2">
		<div>
			<h2 class="text-base font-bold text-gray-900">Scan a QR code</h2>
			<p class="text-xs text-gray-500">Point the camera at a request QR code or an equipment label</p>
		</div>
		<span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-500"><X size={16} /></span>
	</div>
	<div class="px-5 pb-6">
		<div class="flex flex-col items-center gap-4 py-4">
			<div class="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100"><CheckCircle2 size={32} class="text-emerald-600" /></div>
			<div class="text-center">
				<p class="text-xs font-semibold tracking-widest text-gray-500 uppercase">Request found</p>
				<p class="mt-1 font-mono text-xl font-bold text-gray-900">REQ-224</p>
				<p class="mt-0.5 text-sm text-gray-600">Juan Dela Cruz</p>
				<span class="mt-2 inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold {statusBadge('ready_for_pickup')}">{statusLabel('ready_for_pickup')}</span>
			</div>
			<div class="flex w-full gap-3">
				<span class="flex-1 rounded-xl border border-gray-200 bg-white py-3 text-center text-sm font-semibold text-gray-700">Scan again</span>
				<span class="flex-1 rounded-xl bg-pink-600 py-3 text-center text-sm font-semibold text-white">Open request</span>
			</div>
		</div>
	</div>
</div>
