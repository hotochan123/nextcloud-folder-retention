/**
 * Room for the file name in the Files app list (job 670): when the list gets narrow (sidebar
 * open, tablet, phone), the app's own tag, then the text of the deletion date and at last the date
 * itself step back so the file name stays readable. The step depends only on the width of the list
 * and whether the sidebar is open, never on the width of a name (hiding would otherwise flip the
 * step back and forth). Pure – runs under node --test; src/files.js applies it.
 */

/** From this list width on, tag and deletion date show as before */
export const FULL_MIN = 960
/** From this list width on, the date keeps its text; below, a short text (shortStyle; 1440 × 900 with the sidebar: 734 px) */
export const COMPACT_MIN = 720
/**
 * From this list width on, Nextcloud's Modified column stays; below it gives way to the name
 * (Nextcloud's own columns take about 370 px there). The clock icon of the date stays below too
 * ("narrow": a narrow window, split screen – nothing else shows the date), except while the sidebar
 * is open ("tight", a tablet: 520–545 px): then it leaves the row as well, the sidebar shows date
 * and modification time of the chosen file
 */
export const MINIMAL_MIN = 600

/** Attribute on <html> that carries the step */
export const ROOM_ATTR = 'data-folder-retention-room'

/**
 * The deletion date as inline action in the row (files-list__row-action-<id>); only the inline one:
 * below 512 px Nextcloud lists it in the row menu with the same class, and there it must stay
 */
const BADGE = '.files-list__row-action--inline.files-list__row-action-folder_retention-deletion-date'
/** The inline slot of Nextcloud's system tags app (action id system-tags) */
const TAG_SLOT = '.files-list__row-action-system-tags'
/** Nextcloud's Modified column of the list (header, rows, footer) */
const MTIME = '.files-list .files-list__row-mtime'

/**
 * Step for a list width in CSS pixels; an unknown width (0, NaN) keeps everything visible.
 * Below MINIMAL_MIN "tight" while the sidebar is open, else "narrow".
 *
 * @param {number} width
 * @param {boolean} [sidebarOpen] whether the Files sidebar is open
 * @return {'full'|'compact'|'minimal'|'narrow'|'tight'}
 */
export function roomFor(width, sidebarOpen = false) {
	if (!(width > 0) || width >= FULL_MIN) {
		return 'full'
	}
	if (width >= COMPACT_MIN) {
		return 'compact'
	}
	if (width >= MINIMAL_MIN) {
		return 'minimal'
	}
	return sidebarOpen === true ? 'tight' : 'narrow'
}

/** CSS string literal for an attribute value (CSS.escape is for identifiers, not strings) */
export function cssString(value) {
	return '"' + String(value).replace(/[\\"]/g, (c) => '\\' + c).replace(/[\n\r\f]/g, (c) => '\\' + c.charCodeAt(0).toString(16) + ' ') + '"'
}

/**
 * Style sheet: from "compact" on the app's own tags (by exact name) leave the row, and so does the
 * whole tag slot when no other tag is left in it (Nextcloud gives the empty list a minimum width);
 * in "minimal" and "narrow" the date shows only its icon (in "minimal" shortStyle adds a short text); in "narrow" and "tight" Nextcloud's
 * Modified column leaves the row (its width goes to the name), in "tight" (sidebar open) the date too.
 * Foreign tags are never touched.
 *
 * @param {string[]} tagNames names of the tags the app created (initial state tag-names)
 * @return {string}
 */
export function roomStyle(tagNames) {
	const room = (name) => `:root[${ROOM_ATTR}="${name}"]`
	const rooms = ['compact', 'minimal', 'narrow', 'tight'].map(room)
	const names = (Array.isArray(tagNames) ? tagNames : []).filter((name) => typeof name === 'string' && name !== '')
	const rules = []
	if (names.length > 0) {
		const own = names.map((name) => `[data-systemtag-name=${cssString(name)}]`)
		const tags = rooms.flatMap((r) => own.map((attr) => `${r} .files-list__system-tag${attr}`))
		rules.push(`${tags.join(',\n')} {\n\tdisplay: none !important;\n}`)
		// a visible tag that is not the app's: then the slot stays
		const foreign = `.files-list__system-tag:not(.hidden-visually)${own.map((attr) => `:not(${attr})`).join('')}`
		const slots = rooms.map((r) => `${r} ${TAG_SLOT}:has([data-systemtag-name]):not(:has(${foreign}))`)
		rules.push(`${slots.join(',\n')} {\n\tdisplay: none !important;\n}`)
	}
	rules.push(`${room('minimal')} ${BADGE} .button-vue__text,\n${room('narrow')} ${BADGE} .button-vue__text {\n\tdisplay: none !important;\n}`)
	rules.push(`${room('narrow')} ${MTIME},\n${room('tight')} ${MTIME} {\n\tdisplay: none !important;\n}`)
	rules.push(`${room('tight')} ${BADGE} {\n\tdisplay: none !important;\n}`)
	return rules.join('\n')
}

/**
 * Style sheet of the short date texts in "minimal" (job 686: with the sidebar open on a laptop every
 * due row showed the same clock icon): per file id of a row, its badge shows the short text ("Due",
 * "3 d", "27.12.") instead of the icon only. Bound to the row's file id, which Nextcloud keeps on a
 * reused row, so a text never lands on another file's row. Ids other than digits are dropped.
 *
 * @param {Map<number|string, string>|Iterable<[number|string, string]>} shorts file id → short text
 * @return {string}
 */
export function shortStyle(shorts) {
	const rules = []
	for (const [id, text] of shorts ?? []) {
		const key = String(id)
		if (!/^\d+$/.test(key) || typeof text !== 'string' || text === '') {
			continue
		}
		const scope = `:root[${ROOM_ATTR}="minimal"] [data-cy-files-list-row-fileid="${key}"] ${BADGE}`
		rules.push(`${scope} .button-vue__wrapper::after {\n\tcontent: ${cssString(text)};\n\tmargin-inline-start: 2px;\n\twhite-space: nowrap;\n}`)
		// the 16 px clock keeps a narrow slot next to the text and the button a small end padding: the
		// name gets most of the room back
		rules.push(`${scope} .button-vue__icon {\n\twidth: 24px !important;\n\tmin-width: 24px !important;\n}`)
		rules.push(`${scope} {\n\tpadding-inline: 0 6px !important;\n}`)
	}
	return rules.join('\n')
}
