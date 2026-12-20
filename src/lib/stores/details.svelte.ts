/**
 * One details panel for the whole signed-in app. Anywhere a record is named
 * (a piece of equipment, a request number, a student, a replacement case),
 * clicking it calls one of the openers below; DetailsHost, mounted once in
 * the protected layout, shows that record's panel on top of whatever is open.
 * Panels stack: opening equipment from a request and closing it goes back to
 * the request.
 */
export type DetailKind = 'equipment' | 'request' | 'case' | 'person';
export interface DetailEntry {
	kind: DetailKind;
	id: string;
	/** The list open inside the panel, so Back from a record returns to it. */
	view?: string | null;
}

let stack = $state<DetailEntry[]>([]);

export const details = {
	/** The panel on top, or null. */
	get top(): DetailEntry | null {
		return stack.length ? stack[stack.length - 1] : null;
	},
	/** How many panels are open (more than one shows a Back button). */
	get depth(): number {
		return stack.length;
	}
};

/** `view` opens the panel straight on one of its lists. */
export function openDetails(kind: DetailKind, id: string | number | null | undefined, view: string | null = null): void {
	if (id === null || id === undefined || id === '') return;
	const entry: DetailEntry = { kind, id: String(id), view };
	const top = details.top;
	if (top && top.kind === entry.kind && top.id === entry.id) return;
	// Already further down: go back to it instead of stacking a copy.
	const at = stack.findIndex((e) => e.kind === entry.kind && e.id === entry.id);
	stack = at >= 0 ? stack.slice(0, at + 1) : [...stack.slice(-5), entry];
}

export const openEquipment = (id: string | number | null | undefined) => openDetails('equipment', id);
export const openRequest = (id: string | number | null | undefined) => openDetails('request', id);
export const openCase = (id: string | number | null | undefined) => openDetails('case', id);
export const openPerson = (id: string | number | null | undefined) => openDetails('person', id);

/** Remembers which list is open inside the panel on top. */
export function rememberView(kind: DetailKind, id: string, view: string | null): void {
	const top = stack[stack.length - 1];
	if (top?.kind === kind && top.id === id) top.view = view;
}

/** Closes the panel on top (back to the one under it). */
export function closeDetails(): void {
	stack = stack.slice(0, -1);
}

/** Closes every panel (on navigation). */
export function closeAllDetails(): void {
	stack = [];
}
