/** Roles that share the account pages (Profile, Settings, Notifications, Help). */
export type AccountRole = 'custodian' | 'admin' | 'superadmin' | 'instructor' | 'student';

export const ROLE_LABEL: Record<AccountRole, string> = {
	custodian: 'Custodian',
	admin: 'Admin',
	superadmin: 'Superadmin',
	instructor: 'Instructor',
	student: 'Student'
};

export const PORTAL_TITLE: Record<AccountRole, string> = {
	custodian: 'Custodian Portal',
	admin: 'Admin Portal',
	superadmin: 'Superadmin Portal',
	instructor: 'Instructor Portal',
	student: 'Student Portal'
};
