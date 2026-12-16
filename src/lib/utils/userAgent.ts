/**
 * A short, readable label for a browser's User-Agent string, such as
 * "Chrome on Windows" or "Safari on iPhone". `mobile` says which icon fits.
 */
export interface DeviceInfo {
	label: string;
	mobile: boolean;
}

export function describeUserAgent(ua: string | null | undefined): DeviceInfo | null {
	if (!ua) return null;

	let os = '';
	let mobile = false;
	if (/iPhone/i.test(ua)) [os, mobile] = ['iPhone', true];
	else if (/iPad/i.test(ua)) [os, mobile] = ['iPad', true];
	else if (/Android/i.test(ua)) [os, mobile] = ['Android', true];
	else if (/Windows/i.test(ua)) os = 'Windows';
	else if (/Mac OS X|Macintosh/i.test(ua)) os = 'Mac';
	else if (/CrOS/i.test(ua)) os = 'Chromebook';
	else if (/Linux/i.test(ua)) os = 'Linux';

	// Order matters: Edge and Opera also say "Chrome"; Chrome also says "Safari".
	let browser = '';
	if (/Edg\//i.test(ua)) browser = 'Edge';
	else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
	else if (/SamsungBrowser/i.test(ua)) browser = 'Samsung Internet';
	else if (/Firefox\/|FxiOS/i.test(ua)) browser = 'Firefox';
	else if (/Chrome\/|CriOS/i.test(ua)) browser = 'Chrome';
	else if (/Safari\//i.test(ua)) browser = 'Safari';

	if (!os && !browser) return { label: 'Unknown device', mobile };
	if (!os) return { label: browser, mobile };
	if (!browser) return { label: os, mobile };
	return { label: `${browser} on ${os}`, mobile };
}
