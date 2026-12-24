/**
 * Menus for the shared app shell, one per role. Every role uses the same
 * sidebar, top bar and bottom bar; only these lists differ.
 *
 * Navigation by screen size (Apple HIG tab bars, Material 3 navigation bar,
 * rail and drawer): phones under 600px get a bottom bar with `bar` + More,
 * tablets 600–1023px the sidebar as an icon rail, 1024px and up the full sidebar.
 */
import type { Component } from 'svelte';
import {
	Home,
	Box,
	ClipboardList,
	Clock,
	ArrowLeftRight,
	ChartColumn,
	Users,
	ListChecks,
	FileText,
	ShieldCheck,
	LifeBuoy,
	Plus,
	ScrollText,
	ScanLine
} from 'lucide-svelte';

export type ShellRole = 'custodian' | 'admin' | 'superadmin' | 'instructor' | 'student';

/** Live counts a menu entry can show; filled in by the shell. */
export type BadgeKey = 'needsYou' | 'walkInsOut' | 'cart';

export interface NavEntry {
	name: string;
	href: string;
	icon: Component;
	badge?: BadgeKey;
}

export interface BarEntry {
	name: string;
	/** A link, or `scan` for the custodian's raised QR button. */
	href?: string;
	action?: 'scan';
	icon: Component;
	/** The raised centre button. */
	mid?: boolean;
	badge?: BadgeKey;
}

export interface AccountLink {
	name: string;
	href: string;
}

export interface RoleNav {
	title: string;
	subtitle: string;
	home: string;
	groups: { title: string; items: NavEntry[] }[];
	/** Four entries for the phone bottom bar; More opens the full menu. */
	bar: BarEntry[];
	notifications: string;
	account: AccountLink[];
	/** Staff who hand equipment over scan request QR codes. */
	canScan: boolean;
}

const I = { Home, Box, ClipboardList, Clock, ArrowLeftRight, ChartColumn, Users, ListChecks, FileText, ShieldCheck, LifeBuoy, Plus, ScrollText, ScanLine } as unknown as Record<string, Component>;

export const NAV: Record<ShellRole, RoleNav> = {
	custodian: {
		title: 'Custodian',
		subtitle: 'Lab Management',
		home: '/custodian/dashboard',
		groups: [
			{
				title: 'Menu',
				items: [
					{ name: 'Dashboard', href: '/custodian/dashboard', icon: I.Home },
					{ name: 'Inventory', href: '/custodian/inventory', icon: I.Box },
					{ name: 'Requests', href: '/custodian/requests', icon: I.ClipboardList, badge: 'needsYou' },
					{ name: 'History', href: '/custodian/history', icon: I.Clock },
					{ name: 'Walk-ins', href: '/custodian/transactions', icon: I.ArrowLeftRight, badge: 'walkInsOut' },
					{ name: 'Reports', href: '/custodian/reports', icon: I.ChartColumn }
				]
			}
		],
		bar: [
			{ name: 'Home', href: '/custodian/dashboard', icon: I.Home },
			{ name: 'Requests', href: '/custodian/requests', icon: I.ClipboardList, badge: 'needsYou' },
			{ name: 'Scan', action: 'scan', icon: I.ScanLine, mid: true },
			{ name: 'Walk-ins', href: '/custodian/transactions', icon: I.ArrowLeftRight, badge: 'walkInsOut' }
		],
		notifications: '/custodian/notifications',
		account: [
			{ name: 'Profile', href: '/custodian/account/profile' },
			{ name: 'Settings', href: '/custodian/account/settings' },
			{ name: 'Activity log', href: '/custodian/activity-logs' },
			{ name: 'Help and support', href: '/custodian/account/help' }
		],
		canScan: true
	},
	admin: {
		title: 'Admin',
		subtitle: 'Lab Administration',
		home: '/admin/dashboard',
		groups: [
			{
				title: 'Menu',
				items: [
					{ name: 'Dashboard', href: '/admin/dashboard', icon: I.Home },
					{ name: 'Inventory', href: '/admin/inventory', icon: I.Box },
					{ name: 'Requests', href: '/admin/requests', icon: I.ClipboardList, badge: 'needsYou' },
					{ name: 'History', href: '/admin/history', icon: I.Clock },
					{ name: 'Walk-ins', href: '/admin/transactions', icon: I.ArrowLeftRight },
					{ name: 'Reports', href: '/admin/analytics', icon: I.ChartColumn }
				]
			},
			{
				title: 'System',
				items: [{ name: 'Support inbox', href: '/admin/support', icon: I.LifeBuoy }]
			}
		],
		bar: [
			{ name: 'Home', href: '/admin/dashboard', icon: I.Home },
			{ name: 'Requests', href: '/admin/requests', icon: I.ClipboardList, badge: 'needsYou' },
			{ name: 'Inventory', href: '/admin/inventory', icon: I.Box },
			{ name: 'History', href: '/admin/history', icon: I.Clock }
		],
		notifications: '/admin/notifications',
		account: [
			{ name: 'Profile', href: '/admin/account/profile' },
			{ name: 'Settings', href: '/admin/account/settings' },
			{ name: 'Activity log', href: '/admin/activity-logs' }
		],
		canScan: true
	},
	superadmin: {
		title: 'Superadmin',
		subtitle: 'System Administration',
		home: '/superadmin/dashboard',
		groups: [
			{ title: 'Overview', items: [{ name: 'Dashboard', href: '/superadmin/dashboard', icon: I.Home }] },
			{
				title: 'People',
				items: [
					{ name: 'Users', href: '/superadmin/users', icon: I.Users },
					{ name: 'Class codes', href: '/superadmin/class-codes', icon: I.ListChecks }
				]
			},
			{
				title: 'Lab',
				items: [
					{ name: 'Requests', href: '/superadmin/requests', icon: I.ClipboardList, badge: 'needsYou' },
					{ name: 'History', href: '/superadmin/history', icon: I.Clock },
					{ name: 'Walk-ins', href: '/superadmin/transactions', icon: I.ArrowLeftRight },
					{ name: 'Inventory', href: '/superadmin/inventory', icon: I.Box },
					{ name: 'Reports', href: '/superadmin/analytics', icon: I.ChartColumn }
				]
			},
			{
				title: 'System',
				items: [
					{ name: 'Audit log', href: '/superadmin/audit', icon: I.ScrollText },
					{ name: 'Security', href: '/superadmin/security', icon: I.ShieldCheck },
					{ name: 'Support inbox', href: '/superadmin/support', icon: I.LifeBuoy }
				]
			}
		],
		bar: [
			{ name: 'Home', href: '/superadmin/dashboard', icon: I.Home },
			{ name: 'Users', href: '/superadmin/users', icon: I.Users },
			{ name: 'Requests', href: '/superadmin/requests', icon: I.ClipboardList, badge: 'needsYou' },
			{ name: 'Security', href: '/superadmin/security', icon: I.ShieldCheck }
		],
		notifications: '/superadmin/notifications',
		account: [
			{ name: 'Profile', href: '/superadmin/account/profile' },
			{ name: 'Settings', href: '/superadmin/settings' },
			{ name: 'Activity log', href: '/superadmin/activity-logs' }
		],
		canScan: false
	},
	instructor: {
		title: 'Instructor',
		subtitle: 'Class Management',
		home: '/instructor/dashboard',
		groups: [
			{
				title: 'Menu',
				items: [
					{ name: 'Dashboard', href: '/instructor/dashboard', icon: I.Home },
					{ name: 'Equipment catalog', href: '/instructor/catalog', icon: I.Box },
					{ name: 'Requests', href: '/instructor/requests', icon: I.ClipboardList },
					{ name: 'History', href: '/instructor/history', icon: I.Clock },
					{ name: 'Walk-ins', href: '/instructor/transactions', icon: I.ArrowLeftRight },
					{ name: 'Reports', href: '/instructor/reports', icon: I.ChartColumn }
				]
			}
		],
		bar: [
			{ name: 'Home', href: '/instructor/dashboard', icon: I.Home },
			{ name: 'Requests', href: '/instructor/requests', icon: I.ClipboardList },
			{ name: 'Catalog', href: '/instructor/catalog', icon: I.Box },
			{ name: 'History', href: '/instructor/history', icon: I.Clock }
		],
		notifications: '/instructor/notifications',
		account: [
			{ name: 'Profile', href: '/instructor/account/profile' },
			{ name: 'Settings', href: '/instructor/account/settings' },
			{ name: 'Activity log', href: '/instructor/account/activity-logs' },
			{ name: 'Help and support', href: '/instructor/account/help' }
		],
		canScan: false
	},
	student: {
		title: 'Student Portal',
		subtitle: 'CHTM Cooks',
		home: '/student/dashboard',
		groups: [
			{
				title: 'Menu',
				items: [
					{ name: 'Dashboard', href: '/student/dashboard', icon: I.Home },
					{ name: 'Equipment catalog', href: '/student/catalog', icon: I.Box },
					{ name: 'Request equipment', href: '/student/request', icon: I.Plus, badge: 'cart' },
					{ name: 'History', href: '/student/account/history', icon: I.Clock },
					{ name: 'Rules and guidelines', href: '/student/rules', icon: I.FileText }
				]
			}
		],
		bar: [
			{ name: 'Home', href: '/student/dashboard', icon: I.Home },
			{ name: 'Catalog', href: '/student/catalog', icon: I.Box },
			{ name: 'Request', href: '/student/request', icon: I.Plus, mid: true, badge: 'cart' },
			{ name: 'History', href: '/student/account/history', icon: I.Clock }
		],
		notifications: '/student/account/notifications',
		account: [
			{ name: 'Profile', href: '/student/account/profile' },
			{ name: 'Settings', href: '/student/account/settings' },
			{ name: 'Help and support', href: '/student/account/help' }
		],
		canScan: false
	}
};

/** Whether a menu link is the page being shown (or one of its sub-pages). */
export function isActivePath(pathname: string, href: string): boolean {
	return pathname === href || pathname.startsWith(href + '/');
}

/** Page name for the phone top bar: the deepest menu entry that matches. */
export function pageTitle(role: ShellRole, pathname: string): string {
	const nav = NAV[role];
	const all = [...nav.groups.flatMap((g) => g.items), ...nav.account.map((a) => ({ name: a.name, href: a.href })), { name: 'Notifications', href: nav.notifications }];
	const hit = all.filter((e) => isActivePath(pathname, e.href)).sort((a, b) => b.href.length - a.href.length)[0];
	return hit?.name ?? nav.title;
}
