<script lang="ts">
	import { takeSignOutNotice } from '$lib/session/sessionGuard';
	import { onDestroy, onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { tick } from 'svelte';
	import { authStore } from '$lib/stores/auth';
	import { toastStore } from '$lib/stores/toast';
	import { authApi, ApiErrorHandler, takeTwoFactorHandOff, type TwoFactorChallenge } from '$lib/api/auth';
	import type { UserResponse } from '$lib/types/auth';
	import AuthLayout from '$lib/components/auth/AuthLayout.svelte';
	import Input from '$lib/components/ui/Input.svelte';
	import Button from '$lib/components/ui/Button.svelte';
	import type { LoginRequest } from '$lib/types/auth';
	import { validateEmail, validateRequired } from '$lib/utils/validation';

	// ── Storage keys ──────────────────────────────────────────────────────────
	const KEY_EMAIL  = 'chtm_rm_email';
	const KEY_CRED   = 'chtm_rm_cred';  // { iv, data } base64 JSON
	const KEY_DEVICE = 'chtm_rm_dk';    // base64 exported AES-GCM key
	const KEY_NAME   = 'chtm_rm_name';  // first name of the last signed-in user

	// ── State ─────────────────────────────────────────────────────────────────
	let email = $state('');
	let password = $state('');
	let rememberMe = $state(false);
	let isSubmitting = $state(false);
	let showPassword = $state(false);
	let isResendingVerification = $state(false);
	let showVerificationHelp = $state(false);
	let resendCooldown = $state(0);
	let errors = $state<{ email?: string; password?: string }>({});

	// ── Two-step sign-in (when the Security page requires it) ─────────────────
	let challenge = $state<TwoFactorChallenge | null>(null);
	let code = $state('');
	let codeError = $state('');
	let isVerifying = $state(false);
	let isResendingCode = $state(false);
	let codeResendIn = $state(0);
	let codeTimer: ReturnType<typeof setInterval> | null = null;

	function startCodeResendTimer(seconds: number) {
		codeResendIn = seconds;
		if (codeTimer) clearInterval(codeTimer);
		codeTimer = setInterval(() => {
			codeResendIn = Math.max(0, codeResendIn - 1);
			if (codeResendIn === 0 && codeTimer) {
				clearInterval(codeTimer);
				codeTimer = null;
			}
		}, 1000);
	}

	function cancelTwoFactor() {
		challenge = null;
		code = '';
		codeError = '';
		password = '';
		if (codeTimer) clearInterval(codeTimer);
		codeTimer = null;
	}

	async function handleVerifyCode(e: Event) {
		e.preventDefault();
		if (!challenge || isVerifying) return;
		const digits = code.replace(/\D/g, '');
		if (digits.length !== 6) {
			codeError = 'Enter the 6-digit code from the email.';
			return;
		}
		isVerifying = true;
		codeError = '';
		try {
			const response = await authApi.verifyTwoFactor(challenge.challengeId, digits);
			if (codeTimer) clearInterval(codeTimer);
			await finishSignIn(response.user);
		} catch (error) {
			const message = error instanceof ApiErrorHandler ? error.message : 'Could not check the code. Please try again.';
			if (error instanceof ApiErrorHandler && error.code === 'TWO_FACTOR_EXPIRED') {
				cancelTwoFactor();
				toastStore.error(message, 'Sign-in expired');
			} else {
				codeError = message;
			}
		} finally {
			isVerifying = false;
		}
	}

	async function handleResendCode() {
		if (!challenge || isResendingCode || codeResendIn > 0) return;
		isResendingCode = true;
		try {
			const res = await authApi.resendTwoFactor(challenge.challengeId);
			challenge = { ...challenge, sentTo: res.sentTo };
			code = '';
			codeError = '';
			startCodeResendTimer(res.resendInSeconds);
			toastStore.success(`A new code was sent to ${res.sentTo}.`);
		} catch (error) {
			const message = error instanceof ApiErrorHandler ? error.message : 'Could not send a new code.';
			if (error instanceof ApiErrorHandler && error.code === 'TWO_FACTOR_EXPIRED') {
				cancelTwoFactor();
				toastStore.error(message, 'Sign-in expired');
			} else {
				toastStore.error(message);
			}
		} finally {
			isResendingCode = false;
		}
	}
	let resendCooldownTimer: ReturnType<typeof setInterval> | null = null;

	/** First name of the last authenticated user, restored from localStorage on mount. */
	let savedName = $state<string | null>(null);

	/**
	 * Personalised subtitle:
	 *   Returning user  → "Welcome back, [Name]"
	 *   New / cleared   → "Sign in to your account"
	 */
	const greetingSubtitle = $derived(
		savedName ? `Welcome back, ${savedName}` : 'Sign in to your account'
	);

	function closeVerificationModal() {
		showVerificationHelp = false;
	}

	function startResendCooldown(seconds = 30) {
		if (resendCooldownTimer) {
			clearInterval(resendCooldownTimer);
		}

		resendCooldown = seconds;
		resendCooldownTimer = setInterval(() => {
			if (resendCooldown <= 1) {
				if (resendCooldownTimer) {
					clearInterval(resendCooldownTimer);
					resendCooldownTimer = null;
				}
				resendCooldown = 0;
				return;
			}

			resendCooldown -= 1;
		}, 1000);
	}

	function clearError(field: 'email' | 'password') {
		errors = { ...errors, [field]: undefined };
	}

	function validateLoginForm(normalizedEmail: string): boolean {
		const nextErrors: { email?: string; password?: string } = {};

		const emailError = validateEmail(normalizedEmail);
		if (emailError) {
			nextErrors.email = emailError.message;
		}

		const passwordError = validateRequired(password, 'password');
		if (passwordError) {
			nextErrors.password = passwordError.message;
		}

		errors = nextErrors;
		return Object.keys(nextErrors).length === 0;
	}

	// ── Crypto helpers ────────────────────────────────────────────────────────

	/** Get or create a device-bound AES-GCM key stored in localStorage. */
	async function getDeviceKey(): Promise<CryptoKey> {
		const stored = localStorage.getItem(KEY_DEVICE);
		if (stored) {
			const raw = Uint8Array.from(atob(stored), (c) => c.charCodeAt(0));
			return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
		}
		const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
			'encrypt',
			'decrypt'
		]);
		const exported = await crypto.subtle.exportKey('raw', key);
		localStorage.setItem(KEY_DEVICE, btoa(String.fromCharCode(...new Uint8Array(exported))));
		return key;
	}

	async function encryptPassword(plain: string): Promise<string> {
		const key = await getDeviceKey();
		const iv = crypto.getRandomValues(new Uint8Array(12));
		const enc = await crypto.subtle.encrypt(
			{ name: 'AES-GCM', iv },
			key,
			new TextEncoder().encode(plain)
		);
		return JSON.stringify({
			iv: btoa(String.fromCharCode(...iv)),
			data: btoa(String.fromCharCode(...new Uint8Array(enc)))
		});
	}

	async function decryptPassword(stored: string): Promise<string | null> {
		try {
			const { iv, data } = JSON.parse(stored) as { iv: string; data: string };
			const key = await getDeviceKey();
			const ivBytes = Uint8Array.from(atob(iv), (c) => c.charCodeAt(0));
			const cipher = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
			const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivBytes }, key, cipher);
			return new TextDecoder().decode(plain);
		} catch {
			return null;
		}
	}

	// ── Lifecycle ─────────────────────────────────────────────────────────────

	onMount(async () => {
		// Signed out by an administrator or after inactivity: say so.
		const notice = takeSignOutNotice();
		if (notice) toastStore.warning(notice, 'Signed out', 10_000);

		// Sent here from a staff shortcut that needs the emailed code.
		const handedOff = takeTwoFactorHandOff();
		if (handedOff) {
			challenge = handedOff;
			startCodeResendTimer(handedOff.resendInSeconds);
		}

		const savedEmail = localStorage.getItem(KEY_EMAIL);
		const savedCred = localStorage.getItem(KEY_CRED);
		if (savedEmail && savedCred) {
			email = savedEmail;
			rememberMe = true;
			const plain = await decryptPassword(savedCred);
			if (plain) password = plain;
		}
		// Restore the last authenticated user's first name for the personalised greeting.
		const storedName = localStorage.getItem(KEY_NAME);
		if (storedName) savedName = storedName;
	});

	onDestroy(() => {
		if (codeTimer) clearInterval(codeTimer);
		if (resendCooldownTimer) {
			clearInterval(resendCooldownTimer);
		}
	});

	async function handleResendVerificationEmail() {
		const normalizedEmail = email.trim().toLowerCase();

		const emailError = validateEmail(normalizedEmail);
		if (emailError) {
			errors = { ...errors, email: emailError.message };
			toastStore.error('Enter a valid email first.', 'Cannot Resend Verification');
			return;
		}

		if (resendCooldown > 0 || isResendingVerification) {
			return;
		}

		isResendingVerification = true;

		try {
			const response = await authApi.resendVerification(normalizedEmail);
			toastStore.success(response.message, 'Verification Email Sent');
			startResendCooldown();
		} catch (error) {
			if (error instanceof ApiErrorHandler) {
				toastStore.error(error.message, 'Cannot Resend Verification');
			} else {
				toastStore.error(
					'Failed to resend verification email. Please try again.',
					'Cannot Resend Verification'
				);
			}
		} finally {
			isResendingVerification = false;
		}
	}

	function handleVerificationModalKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			closeVerificationModal();
		}
	}

	// ── Submit ────────────────────────────────────────────────────────────────

	async function finishSignIn(user: UserResponse) {
		authStore.login(user);

		// Persist the user's first name so the greeting is personalised on the next visit.
		if (user.firstName) {
			localStorage.setItem(KEY_NAME, user.firstName);
		}

		await tick();

		if (user.role === 'student') {
			goto('/student/dashboard');
		} else if (user.role === 'instructor') {
			goto('/instructor/dashboard');
		} else if (user.role === 'custodian') {
			goto('/custodian/dashboard');
		} else if (user.role === 'superadmin') {
			goto('/superadmin/dashboard');
		} else {
			goto('/admin/dashboard');
		}
	}

	async function handleSubmit(e: Event) {
		e.preventDefault();

		const normalizedEmail = email.trim().toLowerCase();
		if (!validateLoginForm(normalizedEmail)) {
			return;
		}

		isSubmitting = true;
		email = normalizedEmail;

		if (rememberMe && normalizedEmail && password) {
			localStorage.setItem(KEY_EMAIL, normalizedEmail);
			localStorage.setItem(KEY_CRED, await encryptPassword(password));
		} else {
			localStorage.removeItem(KEY_EMAIL);
			localStorage.removeItem(KEY_CRED);
			localStorage.removeItem(KEY_NAME);
			// Keep the device key so it can be reused if they re-enable remember me
		}

		try {
			const formData: LoginRequest = { email: normalizedEmail, password, rememberMe };
			const response = await authApi.login(formData);
			showVerificationHelp = false;

			// Two-step sign-in: ask for the emailed code.
			if ('twoFactorRequired' in response) {
				challenge = response;
				code = '';
				codeError = '';
				startCodeResendTimer(response.resendInSeconds);
				await tick();
				document.getElementById('signin-code')?.focus();
				return;
			}

			await finishSignIn(response.user);
		} catch (error) {
			if (error instanceof ApiErrorHandler) {
				const isEmailNotVerified =
					error.status === 401 && /email not verified/i.test(error.message);
				const isInvalidCredentials =
					error.status === 401 &&
					/invalid credentials|invalid email or password/i.test(error.message);

				if (isEmailNotVerified) {
					showVerificationHelp = true;
					toastStore.error(
						'Email not verified. Please verify your email or resend a new link below.',
						'Login Failed'
					);
				} else if (isInvalidCredentials) {
					showVerificationHelp = false;
					toastStore.error('Invalid email or password. Please try again.', 'Login Failed');
				} else {
					showVerificationHelp = false;
					toastStore.error(error.message, 'Login Failed');
				}
			} else {
				showVerificationHelp = false;
				toastStore.error('An unexpected error occurred. Please try again.', 'Login Failed');
			}
		} finally {
			isSubmitting = false;
		}
	}
</script>

<svelte:head>
	<title>Sign In - CHTM Cooks</title>
</svelte:head>

<AuthLayout title="CHTM Cooks" subtitle={greetingSubtitle}>
	{#snippet children()}
		{#if challenge}
			<form onsubmit={handleVerifyCode} class="space-y-5" novalidate>
				<div class="text-center">
					<h2 class="text-lg font-bold text-gray-900">Check your email</h2>
					<p class="mt-1 text-sm text-gray-600">
						We sent a 6-digit sign-in code to <span class="font-semibold text-gray-800">{challenge.sentTo}</span>.
						It expires in {Math.round(challenge.expiresInSeconds / 60)} minutes.
					</p>
				</div>
				<div>
					<label for="signin-code" class="mb-1.5 block text-sm font-medium text-gray-700">Sign-in code</label>
					<input
						id="signin-code"
						type="text"
						inputmode="numeric"
						autocomplete="one-time-code"
						maxlength="6"
						placeholder="000000"
						bind:value={code}
						oninput={() => { code = code.replace(/\D/g, '').slice(0, 6); codeError = ''; }}
						disabled={isVerifying}
						class="w-full rounded-xl border px-4 py-3 text-center font-mono text-2xl tracking-[0.5em] focus:outline-none focus:ring-2 {codeError ? 'border-red-400 focus:ring-red-200' : 'border-gray-300 focus:border-pink-500 focus:ring-pink-200'}"
						aria-invalid={codeError ? 'true' : 'false'}
						aria-describedby={codeError ? 'signin-code-error' : undefined}
					/>
					{#if codeError}
						<p id="signin-code-error" class="mt-1.5 text-sm text-red-600">{codeError}</p>
					{/if}
				</div>
				<Button type="submit" variant="primary" size="lg" fullWidth loading={isVerifying}>Verify and sign in</Button>
				<div class="flex items-center justify-between text-sm">
					<button type="button" onclick={cancelTwoFactor} class="font-medium text-gray-500 hover:text-gray-700">
						← Use a different account
					</button>
					<button
						type="button"
						onclick={handleResendCode}
						disabled={codeResendIn > 0 || isResendingCode}
						class="font-semibold text-pink-600 hover:text-pink-700 disabled:cursor-not-allowed disabled:text-gray-400"
					>
						{isResendingCode ? 'Sending...' : codeResendIn > 0 ? `Resend code in ${codeResendIn}s` : 'Resend code'}
					</button>
				</div>
			</form>
		{:else}
		<form onsubmit={handleSubmit} class="space-y-6" novalidate>
			<!-- Email Input -->
			<Input
				id="email"
				type="email"
				label="Email Address"
				placeholder="your.email@gordoncollege.edu.ph"
				bind:value={email}
				error={errors.email}
				required
				autocomplete="username"
				oninput={() => clearError('email')}
				disabled={isSubmitting}
			/>

			<!-- Password Input -->
			<div>
				<Input
					id="password"
					type={showPassword ? 'text' : 'password'}
					label="Password"
					placeholder="Enter your password"
					bind:value={password}
					error={errors.password}
					required
					autocomplete="current-password"
					oninput={() => clearError('password')}
					disabled={isSubmitting}
				/>

				<div class="mt-4 flex flex-wrap items-center justify-between gap-4">
					<!-- Remember Me Checkbox -->
					<label class="group flex cursor-pointer items-center">
						<input
							type="checkbox"
							bind:checked={rememberMe}
							class="h-4 w-4 rounded border-gray-300 text-pink-600 transition-colors duration-200 focus:ring-pink-500 focus:ring-offset-0"
							disabled={isSubmitting}
						/>
						<span
							class="ml-2 text-sm text-gray-700 transition-colors duration-200 select-none group-hover:text-gray-900"
						>
							Remember me
						</span>
					</label>

					<!-- Show Password Checkbox -->
					<label class="group flex cursor-pointer items-center">
						<input
							type="checkbox"
							bind:checked={showPassword}
							class="h-4 w-4 rounded border-gray-300 text-pink-600 transition-colors duration-200 focus:ring-pink-500 focus:ring-offset-0"
							disabled={isSubmitting}
						/>
						<span
							class="ml-2 text-sm text-gray-600 transition-colors duration-200 select-none group-hover:text-gray-900"
							>Show password</span
						>
					</label>
				</div>

				<div class="mt-4 text-right">
					<a
						href="/auth/forgot-password"
						class="group inline-flex items-center gap-1 text-sm font-medium text-pink-600 transition-colors duration-200 hover:text-pink-700"
					>
						<span>Forgot password?</span>
						<svg
							class="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M9 5l7 7-7 7"
							/>
						</svg>
					</a>
				</div>
			</div>

			<!-- Submit Button -->
			<Button type="submit" variant="primary" size="lg" fullWidth loading={isSubmitting}>
				{#if !isSubmitting}
					<svg class="mr-2 h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2"
							d="M11 16l-4-4m0 0l4-4m-4 4h14m-5 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h7a3 3 0 013 3v1"
						/>
					</svg>
				{/if}
				Sign In
			</Button>
		</form>
		{/if}
	{/snippet}
</AuthLayout>

{#if showVerificationHelp}
	<div
		class="fixed inset-0 z-100 flex items-center justify-center p-4"
		role="dialog"
		aria-modal="true"
		aria-labelledby="verification-modal-title"
		tabindex="-1"
		onkeydown={handleVerificationModalKeydown}
	>
		<button
			type="button"
			class="absolute inset-0 bg-black/45 backdrop-blur-[2px]"
			onclick={closeVerificationModal}
			aria-label="Close verification modal"
		></button>

		<div
			class="relative w-full max-w-md rounded-2xl border border-amber-200 bg-white p-5 shadow-2xl"
		>
			<div class="flex items-start justify-between gap-3">
				<div>
					<h3 id="verification-modal-title" class="text-lg font-semibold text-gray-900">
						Email verification required
					</h3>
					<p class="mt-1 text-sm leading-relaxed text-gray-600">
						Your account is not verified yet. Check your inbox for the verification link, or resend
						a new one now.
					</p>
				</div>
				<button
					type="button"
					onclick={closeVerificationModal}
					class="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-600"
					aria-label="Close"
				>
					<svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2"
							d="M6 18L18 6M6 6l12 12"
						/>
					</svg>
				</button>
			</div>

			<div class="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2">
				<button
					type="button"
					onclick={handleResendVerificationEmail}
					disabled={isResendingVerification || resendCooldown > 0}
					class="inline-flex w-full items-center justify-center rounded-xl bg-linear-to-r from-pink-600 to-rose-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md transition duration-200 hover:from-pink-700 hover:to-rose-700 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-pink-500 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
				>
					{#if isResendingVerification}
						Sending...
					{:else if resendCooldown > 0}
						Resend in {resendCooldown}s
					{:else}
						Resend verification email
					{/if}
				</button>
				<button
					type="button"
					onclick={closeVerificationModal}
					class="inline-flex w-full items-center justify-center rounded-xl border border-gray-300 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 transition duration-200 hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:ring-offset-2 focus-visible:outline-none"
				>
					Close
				</button>
			</div>
		</div>
	</div>
{/if}
