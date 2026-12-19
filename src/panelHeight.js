/**
 * Height limit of the pinned detail panel (DetailPanel.vue): from where the panel starts now to `gap`
 * above the end of the visible part of the page's scroll area. While the page is still at the top the
 * sticky panel starts lower than where it sticks, so the limit is smaller and its action bar stays in
 * the window; it grows while the page scrolls until the panel sticks.
 */
export const MIN_PANEL_HEIGHT = 120

/**
 * @param {object} m measures in window coordinates
 * @param {number} m.areaTop top of the scroll area (0 for the document)
 * @param {number} m.areaBottom bottom of the scroll area (innerHeight for the document)
 * @param {number} m.panelTop current top of the panel
 * @param {number} m.innerHeight height of the window
 * @param {number} m.gap the panel's sticky `top`, kept free above and below it
 * @return {number} max-height in px
 */
export function panelMaxHeight({ areaTop, areaBottom, panelTop, innerHeight, gap }) {
	const start = Math.max(panelTop, areaTop + gap)
	const end = Math.min(areaBottom, innerHeight) - gap
	return Math.max(MIN_PANEL_HEIGHT, Math.floor(end - start))
}
