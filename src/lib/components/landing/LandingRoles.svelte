<script lang="ts">
	import {
		GraduationCap,
		ChefHat,
		ScanLine,
		ShieldCheck,
		Send,
		Clock,
		QrCode,
		History,
		UserCheck,
		Users,
		Search,
		ChartColumn,
		ClipboardCheck,
		Package,
		LayoutDashboard
	} from 'lucide-svelte';
	import { reveal } from './reveal';

	const roles = [
		{
			name: 'Student',
			icon: GraduationCap,
			sub: 'Request and borrow',
			title: 'For students',
			desc: 'Request what your lab class needs, follow it live, and claim it with a scan.',
			caps: [
				{ icon: Send, title: 'Request equipment', desc: 'Pick equipment and one of the next two bookable days.' },
				{ icon: Clock, title: 'Track your request', desc: 'See every status change as it happens.' },
				{ icon: QrCode, title: 'Claim with QR', desc: 'Show your code at the desk to collect your items.' },
				{ icon: History, title: 'Your history', desc: 'Every past request and return in one list.' }
			]
		},
		{
			name: 'Instructor',
			icon: ChefHat,
			sub: 'Approve for classes',
			title: 'For instructors',
			desc: 'Review requests from your own classes and keep an eye on what your students borrowed.',
			caps: [
				{ icon: UserCheck, title: 'Approve or decline', desc: 'Decide on each request, with a reason when declining.' },
				{ icon: Users, title: 'Your classes only', desc: 'See requests and students from the classes you teach.' },
				{ icon: Search, title: 'Browse the catalog', desc: 'Check what the lab has before planning a class.' },
				{ icon: ChartColumn, title: 'Class reports', desc: 'Borrowing activity for your classes.' }
			]
		},
		{
			name: 'Custodian',
			icon: ScanLine,
			sub: 'Run the lab desk',
			title: 'For custodians',
			desc: 'Prepare, release and check equipment, and keep the inventory accurate.',
			caps: [
				{ icon: ScanLine, title: 'Scan to release', desc: 'Release a whole request with one QR scan.' },
				{ icon: ClipboardCheck, title: 'Check returns', desc: 'Count each piece and record missing or damaged ones.' },
				{ icon: Package, title: 'Manage inventory', desc: 'Stock, donations and monthly counts in one ledger.' },
				{ icon: Users, title: 'Walk-ins', desc: 'Record borrowing that happens at the desk.' }
			]
		},
		{
			name: 'Administrator',
			icon: ShieldCheck,
			sub: 'Oversee everything',
			title: 'For administrators',
			desc: 'See the whole operation, manage accounts and settings, and export reports.',
			caps: [
				{ icon: LayoutDashboard, title: 'Operations dashboard', desc: 'A live view of requests, stock and returns.' },
				{ icon: ChartColumn, title: 'Reports & exports', desc: 'Monthly analytics, ready to download.' },
				{ icon: Users, title: 'Accounts & classes', desc: 'Manage users, roles and lab classes.' },
				{ icon: ShieldCheck, title: 'Security & audit', desc: 'Activity logs and sign-in protection.' }
			]
		}
	];

	let active = $state(0);
	const role = $derived(roles[active]);
</script>

<section class="sec" id="roles">
	<div class="wrap">
		<div class="sec-head" use:reveal>
			<div class="eyebrow">Built for every role</div>
			<h2 class="h2">One system, the right view for each person.</h2>
			<p class="lead">
				Everyone signs in to the same CHTM Cooks and sees only the pages and actions their role needs.
			</p>
		</div>

		<div class="roles" use:reveal>
			<div class="role-tabs" role="tablist" aria-label="Roles">
				{#each roles as r, i (r.name)}
					{@const Icon = r.icon}
					<button
						class="role-tab"
						class:on={i === active}
						role="tab"
						aria-selected={i === active}
						onclick={() => (active = i)}
					>
						<span class="t-ico"><Icon class="i" /></span>
						<span><b>{r.name}</b><small>{r.sub}</small></span>
					</button>
				{/each}
			</div>
			<div class="role-body" role="tabpanel">
				{#key active}
					<div class="fade">
						<h3>{role.title}</h3>
						<p>{role.desc}</p>
						<div class="cap-grid">
							{#each role.caps as cap (cap.title)}
								{@const Icon = cap.icon}
								<div class="cap"><Icon class="i" /><b>{cap.title}</b><span>{cap.desc}</span></div>
							{/each}
						</div>
					</div>
				{/key}
			</div>
		</div>
	</div>
</section>
