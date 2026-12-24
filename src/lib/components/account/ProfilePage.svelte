<!--
  ProfilePage
  One Profile page for every role (preview PAGES.profile): photo card on the
  left; on the right the details only an admin can change, then the password
  card with its own save button. Students also see their year and block.
-->
<script lang="ts">
	import '$lib/styles/redesign.css';
	import { Camera, Trash2, ShieldCheck, LoaderCircle } from 'lucide-svelte';
	import type { AccountRole } from './accountRoles';
	import { ROLE_LABEL } from './accountRoles';

	let { role }: { role: AccountRole } = $props();
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { get } from 'svelte/store';
	import { browser } from '$app/environment';
	import PasswordStrength from '$lib/components/ui/PasswordStrength.svelte';
	import { toastStore } from '$lib/stores/toast';
	import { MAX_PHOTO_BYTES } from '$lib/utils/shrinkPhoto';
	import { confirmStore } from '$lib/stores/confirm';
	import { authStore } from '$lib/stores/auth';
	import { profileStore } from '$lib/stores/profile';
	import { profileApi } from '$lib/api/profile';
	import type { UserResponse } from '$lib/types/auth';
	import { validatePassword, validatePasswordConfirmation } from '$lib/utils/validation';

	// Check for cached data before mounting to avoid unnecessary loading states
	const cachedStore = browser ? get(profileStore) : null;
	const hasCachedData = cachedStore && cachedStore.profile !== null && profileStore.isProfileCacheValid();
	// First render (server and hydration): otherwise start from the profile
	// cache or the server seed, so the profile renders instead of a skeleton.
	const initialProfile: UserResponse | null = hasCachedData ? cachedStore!.profile : profileApi.peek();

	let loading = $state(!initialProfile);
	let isUploadingPhoto = $state(false);
	let isRemovingPhoto = $state(false);
	let isChangingPassword = $state(false);

	let profile = $state<UserResponse | null>(initialProfile);

	let firstName = $state(initialProfile?.firstName || '');
	let lastName = $state(initialProfile?.lastName || '');
	let email = $state(initialProfile?.email || '');
	let yearLevel = $state(initialProfile?.yearLevel || '');
	let block = $state(initialProfile?.block || '');

	let currentPassword = $state('');
	let newPassword = $state('');
	let confirmPassword = $state('');

	let passwordErrors = $state<Record<string, string>>({});
	let photoInput = $state<HTMLInputElement | null>(null);

	const ALLOWED_PHOTO_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

	function hydrateForm(user: UserResponse) {
		profile = user;
		firstName = user.firstName || '';
		lastName = user.lastName || '';
		email = user.email || '';
		yearLevel = user.yearLevel || '';
		block = user.block || '';
		
		// Update store cache
		profileStore.setProfile(user);
	}

	function getInitials(user: UserResponse | null): string {
		const fallback = ROLE_LABEL[role].slice(0, 2).toUpperCase();
		if (!user) return fallback;
		return `${user.firstName?.[0] ?? ''}${user.lastName?.[0] ?? ''}`.toUpperCase() || fallback;
	}

	async function loadProfile(forceRefresh = false) {
		try {
			// Check if cache is still valid (unless force refresh)
			if (!forceRefresh && profileStore.isProfileCacheValid()) {
				const storeData = get(profileStore);
				if (storeData.profile) {
					hydrateForm(storeData.profile);
					authStore.updateUser(storeData.profile);
					return;
				}
			}
			
			// Fetch fresh data from API
			const user = await profileApi.get(forceRefresh);
			hydrateForm(user);
			authStore.updateUser(user);
		} catch (error) {
			const message = error instanceof Error ? error.message : 'Failed to load profile';
			toastStore.error(message, 'Profile');
		}
	}

	function validatePasswordForm(): boolean {
		const errors: Record<string, string> = {};

		if (!currentPassword) {
			errors.currentPassword = 'Current password is required';
		}

		const newPasswordError = validatePassword(newPassword);
		if (newPasswordError) {
			errors.newPassword = newPasswordError.message;
		}

		const confirmPasswordError = validatePasswordConfirmation(newPassword, confirmPassword);
		if (confirmPasswordError) {
			errors.confirmPassword = confirmPasswordError.message;
		}

		if (currentPassword && newPassword && currentPassword === newPassword) {
			errors.newPassword = 'New password must be different from current password';
		}

		passwordErrors = errors;
		return Object.keys(errors).length === 0;
	}

	async function handlePhotoUpload(event: Event) {
		const input = event.target as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;

		if (!ALLOWED_PHOTO_TYPES.has(file.type)) {
			toastStore.error('Invalid file type. Use JPG, PNG, or WebP.', 'Profile Photo');
			input.value = '';
			return;
		}

		if (file.size > MAX_PHOTO_BYTES) {
			toastStore.error('File is too large. The largest photo allowed is 25 MB.', 'Profile Photo');
			input.value = '';
			return;
		}

		isUploadingPhoto = true;
		try {
			const updatedUser = await profileApi.uploadPhoto(file);
			hydrateForm(updatedUser);
			authStore.updateUser(updatedUser);
			toastStore.success('Profile photo updated successfully', 'Profile');
		} catch (error) {
			const message = error instanceof Error ? error.message : 'Failed to upload photo';
			toastStore.error(message, 'Profile Photo');
		} finally {
			input.value = '';
			isUploadingPhoto = false;
		}
	}

	function openPhotoPicker() {
		if (isUploadingPhoto || isRemovingPhoto) return;
		photoInput?.click();
	}

	async function handleRemovePhoto() {
		if (!profile?.profilePhotoUrl || isRemovingPhoto || isUploadingPhoto) return;

		const confirmed = await confirmStore.warning(
			'Removing your profile photo will reset your avatar to initials. Continue?',
			'Remove Profile Photo',
			'Remove',
			'Cancel'
		);

		if (!confirmed) return;

		isRemovingPhoto = true;
		try {
			const updatedUser = await profileApi.removePhoto();
			hydrateForm(updatedUser);
			authStore.updateUser(updatedUser);
			toastStore.success('Profile photo removed successfully', 'Profile');
		} catch (error) {
			const message = error instanceof Error ? error.message : 'Failed to remove photo';
			toastStore.error(message, 'Profile Photo');
		} finally {
			isRemovingPhoto = false;
		}
	}

	async function handlePasswordChange() {
		if (!validatePasswordForm()) return;

		isChangingPassword = true;
		try {
			await profileApi.changePassword({
				currentPassword,
				newPassword
			});

			toastStore.success('Password changed. Signing you out for security.', 'Password Updated');
			await authStore.logout();
			await goto('/auth/login');
		} catch (error) {
			const message = error instanceof Error ? error.message : 'Failed to change password';
			toastStore.error(message, 'Security');
		} finally {
			isChangingPassword = false;
		}
	}

	onMount(() => {
		let mounted = true;

		(async () => {
			// Check if we should force refresh based on cache validity
			const shouldForceRefresh = !profileStore.isProfileCacheValid();
			
			if (!shouldForceRefresh && hasCachedData) {
				// Use cached data, no need to load
				loading = false;
			} else {
				// Load fresh data
				await loadProfile(shouldForceRefresh);
				if (mounted) {
					loading = false;
				}
			}
		})();

		const unsubscribeSse = profileApi.subscribeToProfileChanges(async () => {
			if (!mounted) return;
			await loadProfile(true);
		});

		return () => {
			mounted = false;
			unsubscribeSse();
		};
	});
</script>

<div class="rd w-full min-w-0">
	<div class="top">
		<div>
			<h1>Profile</h1>
			<p class="sub">Your photo, your details and your password.</p>
		</div>
	</div>

	{#if loading}
		<div class="tw"><p class="empty">Loading your profile…</p></div>
	{:else}
		<div class="two">
			<div class="card" style="text-align:center">
				<div style="position:relative;width:96px;margin:6px auto 12px">
					<span class="av lg" style="width:96px;height:96px;font-size:30px">{#if profile?.profilePhotoUrl}<img src={profile.profilePhotoUrl} alt="" />{:else}{getInitials(profile)}{/if}</span>
				</div>
				<h3>{[firstName, lastName].filter(Boolean).join(' ') || ROLE_LABEL[role]}</h3>
				<p class="s">{ROLE_LABEL[role]}</p>
				<input bind:this={photoInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onchange={handlePhotoUpload} disabled={isUploadingPhoto || isRemovingPhoto} />
				<button type="button" class="btn" style="margin-top:12px" onclick={openPhotoPicker} disabled={isUploadingPhoto || isRemovingPhoto}>{#if isUploadingPhoto}<LoaderCircle size={16} class="animate-spin" />Uploading…{:else}<Camera size={16} />Change photo{/if}</button>
				{#if profile?.profilePhotoUrl}
					<button type="button" class="link" style="display:flex;margin:10px auto 0;color:#dc2626" onclick={handleRemovePhoto} disabled={isRemovingPhoto || isUploadingPhoto}><Trash2 size={13} />{isRemovingPhoto ? 'Removing…' : 'Remove photo'}</button>
				{/if}
				<p class="s">JPG, PNG or WebP, up to 25 MB</p>
			</div>

			<div style="display:grid;gap:16px">
				<div class="card">
					<div class="ch"><h3>Personal information</h3><span class="s"><ShieldCheck size={14} />Only an admin can change these</span></div>
					<div class="form">
						<label class="fld"><span>First name</span><input value={firstName} disabled /></label>
						<label class="fld"><span>Last name</span><input value={lastName} disabled /></label>
						{#if role === 'student'}
							<label class="fld"><span>Year level</span><input value={yearLevel || 'Not set'} disabled /></label>
							<label class="fld"><span>Block</span><input value={block || 'Not set'} disabled /></label>
						{/if}
						<label class="fld full"><span>Email</span><input value={email} disabled /></label>
					</div>
				</div>

				<div class="card">
					<div class="ch"><h3>Change password</h3><span class="s">You are signed out after it changes</span></div>
					<div class="form">
						<label class="fld full"><span>Current password</span><input id="currentPassword" type="password" autocomplete="current-password" bind:value={currentPassword} />{#if passwordErrors.currentPassword}<small class="c-red">{passwordErrors.currentPassword}</small>{/if}</label>
						<label class="fld"><span>New password</span><input id="newPassword" type="password" autocomplete="new-password" placeholder="At least 8 characters" bind:value={newPassword} />{#if passwordErrors.newPassword}<small class="c-red">{passwordErrors.newPassword}</small>{:else}<small>Use letters, numbers and a symbol.</small>{/if}</label>
						<label class="fld"><span>Confirm new password</span><input id="confirmPassword" type="password" autocomplete="new-password" bind:value={confirmPassword} />{#if passwordErrors.confirmPassword}<small class="c-red">{passwordErrors.confirmPassword}</small>{/if}</label>
						{#if newPassword}<div class="full"><PasswordStrength password={newPassword} /></div>{/if}
					</div>
					<div style="display:flex;justify-content:flex-end;margin-top:14px">
						<button type="button" class="btn primary" onclick={handlePasswordChange} disabled={isChangingPassword}>{#if isChangingPassword}<LoaderCircle size={15} class="animate-spin" />Updating…{:else}Update password{/if}</button>
					</div>
				</div>
			</div>
		</div>
	{/if}
</div>
