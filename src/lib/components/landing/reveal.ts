/**
 * Fade a landing section in the first time it scrolls into view.
 *
 * Content is rendered visible on the server; only elements still below the
 * fold when the page hydrates get hidden and faded in, so nothing flashes and
 * nothing stays hidden if scripts never run.
 */
export function reveal(node: HTMLElement) {
	if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

	const rect = node.getBoundingClientRect();
	if (rect.top < window.innerHeight && rect.bottom > 0) return;

	node.classList.add('rv');
	const observer = new IntersectionObserver(
		(entries) => {
			if (entries.some((e) => e.isIntersecting)) {
				node.classList.add('in');
				observer.disconnect();
			}
		},
		{ rootMargin: '0px 0px -8% 0px' }
	);
	observer.observe(node);

	return {
		destroy() {
			observer.disconnect();
		}
	};
}
