<script lang="ts">
	// One inventory page for every staff role; the role decides which
	// actions are shown (the server enforces the same rules).
	import InventoryManager from '$lib/components/inventory/InventoryManager.svelte';
</script>

<InventoryManager role="instructor" />
