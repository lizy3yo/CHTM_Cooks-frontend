import { writable } from 'svelte/store';

/** Laptop sidebar folded down to icons (1024px and wider). */
export const shellCollapsed = writable(false);
/** The full menu opened as a drawer from the phone bottom bar's More button. */
export const shellMenuOpen = writable(false);
