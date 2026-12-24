<script lang="ts">
	import { ChevronDown, MapPin } from 'lucide-svelte';
	import { reveal } from './reveal';

	const faqs = [
		{
			q: 'Who can use CHTM Cooks?',
			a: 'Students enrolled in CHTM laboratory classes at Gordon College, their instructors, the lab custodians and administrators. Your account is set up by CHTM, so there is nothing to register. On your first sign-in you set your own password.'
		},
		{
			q: 'How far ahead can I book equipment?',
			a: 'You can book the day after tomorrow or the day after that. Pick the date and time of your lab class when you send the request.'
		},
		{
			q: 'Can I have more than one request open?',
			a: 'No. You can have one open request at a time. Once it is returned, cancelled or declined, you can send a new one.'
		},
		{
			q: 'How do I pick up my equipment?',
			a: "When your request shows Ready for Pickup, go to the lab desk during lab hours and show your request's QR code. The custodian scans it and releases your items."
		},
		{
			q: 'What if something breaks or goes missing?',
			a: 'The custodian records it when you return your items, and a replacement case is opened. You replace the item as the case describes, and the custodian closes it once it is settled.'
		},
		{
			q: 'I forgot my password. What do I do?',
			a: 'Choose "Forgot password" on the sign-in page and follow the link sent to your email.'
		}
	];

	let open = $state<number[]>([0]);
	function toggle(i: number) {
		open = open.includes(i) ? open.filter((n) => n !== i) : [...open, i];
	}
</script>

<section class="sec" id="faq" style="padding-top:0">
	<div class="wrap faq-wrap">
		<div use:reveal>
			<div class="eyebrow" style="margin-bottom:14px">FAQ</div>
			<h2 class="h2">Common questions</h2>
			<p class="lead" style="font-size:17px">The short answers to what students ask most.</p>
			<div class="help-card">
				<span class="t-ico"><MapPin class="i" /></span>
				<div>
					<b>Still need help?</b>
					<span>Ask the help assistant after signing in, or visit the CHTM laboratory office at Gordon College.</span>
				</div>
			</div>
		</div>
		<div class="faq" use:reveal>
			{#each faqs as item, i (item.q)}
				{@const isOpen = open.includes(i)}
				<div class="q" class:open={isOpen}>
					<button aria-expanded={isOpen} aria-controls="faq-a-{i}" onclick={() => toggle(i)}>
						{item.q}<ChevronDown class="i" />
					</button>
					<div class="a" id="faq-a-{i}" role="region">
						<div><p>{item.a}</p></div>
					</div>
				</div>
			{/each}
		</div>
	</div>
</section>
