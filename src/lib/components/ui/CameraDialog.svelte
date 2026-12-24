<script lang="ts">
	/**
	 * Take one photo with the device's camera: live view, take, then use it or
	 * take it again. Works with a webcam or a phone. When the camera cannot be
	 * opened, the same window offers to choose a photo instead (phones then open
	 * their own camera app).
	 *
	 * Render it beside another Dialog, not inside it.
	 */
	import { onMount, onDestroy } from 'svelte';
	import { Camera, Check, RotateCcw, SwitchCamera, Upload } from 'lucide-svelte';
	import Dialog from './Dialog.svelte';

	interface Props {
		title?: string;
		subtitle?: string;
		onphoto: (file: File) => void;
		onclose: () => void;
	}

	let { title = 'Take a photo', subtitle, onphoto, onclose }: Props = $props();

	let video = $state<HTMLVideoElement | null>(null);
	let stream: MediaStream | null = null;
	let ready = $state(false);
	let problem = $state('');
	let facing = $state<'environment' | 'user'>('environment');
	let canSwitch = $state(false);
	let shot = $state<{ file: File; url: string } | null>(null);
	let closed = false;

	onMount(start);
	onDestroy(() => {
		closed = true;
		stop();
		if (shot) URL.revokeObjectURL(shot.url);
	});

	function stop() {
		stream?.getTracks().forEach((t) => t.stop());
		stream = null;
		ready = false;
	}

	async function start() {
		stop();
		problem = '';
		try {
			if (!navigator.mediaDevices?.getUserMedia) throw new Error('unavailable');
			const opened = await navigator.mediaDevices.getUserMedia({
				video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1440 } }
			});
			// Closed while the browser was still asking for permission.
			if (closed) return opened.getTracks().forEach((t) => t.stop());
			stream = opened;
			if (video) {
				video.srcObject = opened;
				await video.play();
			}
			const cameras = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
			canSwitch = cameras.length > 1;
		} catch (err) {
			stop();
			const name = err instanceof DOMException ? err.name : '';
			problem =
				name === 'NotAllowedError'
					? 'The camera is blocked. Allow it in the browser, then try again.'
					: name === 'NotFoundError'
						? 'This device has no camera.'
						: name === 'NotReadableError'
							? 'Another app is using the camera. Close it, then try again.'
							: 'The camera could not be opened.';
		}
	}

	function switchCamera() {
		facing = facing === 'environment' ? 'user' : 'environment';
		void start();
	}

	async function take() {
		if (!video || !ready) return;
		const canvas = document.createElement('canvas');
		canvas.width = video.videoWidth;
		canvas.height = video.videoHeight;
		canvas.getContext('2d')?.drawImage(video, 0, 0);
		const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.9));
		if (!blob) {
			problem = 'The photo could not be taken. Try again.';
			return;
		}
		const file = new File([blob], `photo-${Date.now()}.jpg`, { type: 'image/jpeg' });
		shot = { file, url: URL.createObjectURL(file) };
		stop();
	}

	function again() {
		if (shot) URL.revokeObjectURL(shot.url);
		shot = null;
		void start();
	}

	function use(file: File | undefined) {
		if (!file) return;
		onphoto(file);
		onclose();
	}
</script>

<Dialog open {title} {subtitle} tone="green" {onclose}>
	{#snippet icon()}<Camera size={22} />{/snippet}
	<div class="camview">
		{#if shot}
			<img src={shot.url} alt="The one you just took" />
		{:else if problem}
			<div class="cammsg" role="alert"><Camera size={26} /><p>{problem}</p></div>
		{:else}
			<!-- svelte-ignore a11y_media_has_caption -->
			<video bind:this={video} playsinline muted onloadeddata={() => (ready = true)}></video>
			{#if !ready}<div class="cammsg"><Camera size={26} /><p>Opening the camera… Choose Allow if the browser asks.</p></div>{/if}
			{#if canSwitch && ready}<button type="button" class="camswitch" onclick={switchCamera} aria-label="Switch camera"><SwitchCamera size={18} /></button>{/if}
		{/if}
	</div>
	{#snippet footer()}
		{#if shot}
			<button type="button" class="btn" onclick={again}><RotateCcw size={15} />Take again</button>
			<button type="button" class="btn primary" onclick={() => use(shot?.file)}><Check size={15} />Use photo</button>
		{:else if problem}
			<button type="button" class="btn" onclick={start}><RotateCcw size={15} />Try again</button>
			<label class="btn primary"><Upload size={15} />Choose a photo<input type="file" accept="image/*" capture="environment" hidden onchange={(e) => use(e.currentTarget.files?.[0])} /></label>
		{:else}
			<button type="button" class="btn" onclick={onclose}>Cancel</button>
			<button type="button" class="btn primary" onclick={take} disabled={!ready}><Camera size={15} />Take photo</button>
		{/if}
	{/snippet}
</Dialog>

<style>
	.camview {
		position: relative;
		aspect-ratio: 4 / 3;
		max-height: 60vh;
		width: 100%;
		border-radius: 14px;
		overflow: hidden;
		background: #111827;
	}
	.camview video,
	.camview img {
		width: 100%;
		height: 100%;
		object-fit: contain;
		display: block;
	}
	.cammsg {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 8px;
		padding: 20px;
		text-align: center;
		font-size: 13px;
		color: #e5e7eb;
	}
	.camswitch {
		position: absolute;
		right: 10px;
		top: 10px;
		width: 40px;
		height: 40px;
		border: 0;
		border-radius: 50%;
		display: grid;
		place-items: center;
		background: rgba(17, 24, 39, 0.65);
		color: #fff;
		cursor: pointer;
	}
</style>
