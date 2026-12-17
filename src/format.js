/** Texts for badges, the plain-language box and the source column. */
import { locale, n, t } from './l10n.js'

/** "1 month", "2 weeks", "Never delete" */
export function periodLabel(rule) {
	if (!rule || rule.periodUnit === 'never') {
		return t('folder_retention', 'Never delete')
	}
	const v = Number(rule.periodValue)
	switch (rule.periodUnit) {
	case 'day':
		return n('folder_retention', '%n day', '%n days', v)
	case 'week':
		return n('folder_retention', '%n week', '%n weeks', v)
	case 'month':
		return n('folder_retention', '%n month', '%n months', v)
	default:
		return `${rule.periodValue} ?`
	}
}

export function isNever(rule) {
	return !rule || rule.periodUnit === 'never'
}

/**
 * Retention period sentence per unit and reference as its own plural text – in German the period
 * takes the dative ("2 Monaten", but "2 Wochen"), which cannot be derived from periodLabel().
 */
function deletionSentence(rule) {
	const v = Number(rule.periodValue)
	const modified = rule.basis === 'modified'
	switch (rule.periodUnit) {
	case 'day':
		return modified
			? n('folder_retention', 'Files are deleted %n day after their last modification.', 'Files are deleted %n days after their last modification.', v)
			: n('folder_retention', 'Files are deleted %n day after upload to Nextcloud.', 'Files are deleted %n days after upload to Nextcloud.', v)
	case 'week':
		return modified
			? n('folder_retention', 'Files are deleted %n week after their last modification.', 'Files are deleted %n weeks after their last modification.', v)
			: n('folder_retention', 'Files are deleted %n week after upload to Nextcloud.', 'Files are deleted %n weeks after upload to Nextcloud.', v)
	case 'month':
		return modified
			? n('folder_retention', 'Files are deleted %n month after their last modification.', 'Files are deleted %n months after their last modification.', v)
			: n('folder_retention', 'Files are deleted %n month after upload to Nextcloud.', 'Files are deleted %n months after upload to Nextcloud.', v)
	default:
		return modified
			? t('folder_retention', 'Files are deleted {period} after their last modification.', { period: periodLabel(rule) })
			: t('folder_retention', 'Files are deleted {period} after upload to Nextcloud.', { period: periodLabel(rule) })
	}
}

/**
 * Plain-language text of the effective outcome, e.g. "Files are deleted 1 month after upload to Nextcloud."
 *
 * @param {object} eff result of store.effective()
 */
export function effectText(eff) {
	const rule = eff.rule
	if (isNever(rule)) {
		return t('folder_retention', 'Files are never deleted automatically.')
	}
	const text = deletionSentence(rule)
	return rule.notify ? text + ' ' + noticeText(rule) : text
}

/** A 1-day rule: the notice window opens on upload, so the notice comes with the first run */
export function isOneDay(rule) {
	return rule?.periodUnit === 'day' && Number(rule.periodValue) === 1
}

/**
 * Sentence on the notice before deletion of a rule with "notify". A file is deleted at the earliest
 * one day after its notice – with a 1-day rule that is later than the period alone says.
 */
export function noticeText(rule) {
	return isOneDay(rule)
		? t('folder_retention', 'With a period of 1 day the people who worked on the files are notified on the first run, so files stay at least one day after that.')
		: t('folder_retention', 'The people who worked on the files are notified one day before deletion.')
}

/**
 * Text of the source column.
 *
 * @param {object} eff result of store.effective()
 * @param {boolean} hasChildren
 * @param {(id: number) => string} nameOf
 */
export function sourceText(eff, hasChildren, nameOf) {
	if (eff.isOwn) {
		if (eff.rule.scope === 'here') {
			return t('folder_retention', 'Own rule · this level only')
		}
		return hasChildren ? t('folder_retention', 'Own rule · passed on') : t('folder_retention', 'Own rule')
	}
	if (eff.isDefault) {
		return eff.isPersonal
			? t('folder_retention', 'inherited from Personal folders')
			: t('folder_retention', 'inherited from Default rule')
	}
	return t('folder_retention', 'inherited from {name}', { name: nameOf(eff.sourceId) })
}

/** Where the reference date comes from (column in the log and in the preview) */
export function sourceLabel(src) {
	switch (src) {
	case 'created': return t('folder_retention', 'creation according to client')
	case 'upload': return t('folder_retention', 'upload to Nextcloud')
	case 'seen': return t('folder_retention', 'first seen')
	case 'restored': return t('folder_retention', 'restored')
	case 'mtime': return t('folder_retention', 'modification')
	default: return src
	}
}

export function formatDate(ts) {
	if (!ts) {
		return '–'
	}
	return new Date(ts * 1000).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })
}

export function formatSize(bytes) {
	if (bytes < 1024) {
		return `${bytes} B`
	}
	const units = ['KB', 'MB', 'GB', 'TB']
	let v = bytes / 1024
	let i = 0
	while (v >= 1024 && i < units.length - 1) {
		v /= 1024
		i++
	}
	return `${v.toLocaleString(locale(), { maximumFractionDigits: 1 })} ${units[i]}`
}

/**
 * Request to lift blocks: only the displayed areas, each with the displayed
 * timestamp – a block set again in the meantime (different timestamp) stays in place.
 *
 * @param {Array<{key: string, at: number}>} entries
 */
export function unblockPayload(entries) {
	return { unblock: entries.map(b => ({ key: b.key, at: b.at })) }
}

/**
 * Status group of a log entry, like LogSummary::category() in the backend: anything unknown counts as an error.
 * A "would delete" with supersededAt no longer applies (rule changed, file no longer due, deleted or gone).
 */
export function categoryOf(status, supersededAt = null) {
	if (status === 'would_delete' && supersededAt) return 'superseded'
	if (['deleted', 'would_delete', 'notified', 'would_notify'].includes(status)) return status
	return status.startsWith('skipped') ? 'skipped' : 'error'
}

/** Badge tone per status group */
export const CATEGORY_TONE = { error: 'error', deleted: 'delete', would_delete: 'sim', superseded: 'old', notified: 'skip', would_notify: 'skip', skipped: 'skip' }

export function baseName(path) {
	return path.slice(path.lastIndexOf('/') + 1)
}

/**
 * Only mention the reference source when it deviates from the normal case: upload time (period from upload) and
 * modification time (period from modification) follow from the rule.
 */
export function unusualSource(src) {
	return src !== 'upload' && src !== 'mtime'
}

/** Display the day "2026-10-04" (instance time zone) without conversion */
export function formatDay(date) {
	const [y, m, d] = date.split('-').map(Number)
	return new Date(y, m - 1, d).toLocaleDateString(locale(), { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
}

export function formatTime(ts) {
	return ts ? new Date(ts * 1000).toLocaleTimeString(locale(), { timeStyle: 'short' }) : '–'
}

/**
 * Counts per status group as badges, only those present.
 *
 * @param {{deleted: number, would_delete: number, superseded?: number, notified?: number, would_notify?: number, skipped: number, error: number}} counts
 * @return {Array<{key: string, label: string, tone: string}>}
 */
export function countChips(counts) {
	const chips = [
		['error', c => n('folder_retention', '%n error', '%n errors', c)],
		['deleted', c => n('folder_retention', '%n deleted', '%n deleted', c)],
		['would_delete', c => n('folder_retention', '%n would be deleted', '%n would be deleted', c)],
		// files whose people were notified (one notification per person may cover many files)
		['notified', c => n('folder_retention', '%n notified', '%n notified', c)],
		['would_notify', c => n('folder_retention', '%n would be notified', '%n would be notified', c)],
		['skipped', c => n('folder_retention', '%n skipped', '%n skipped', c)],
		['superseded', c => n('folder_retention', '%n superseded', '%n superseded', c)],
	]
	return chips.filter(([key]) => counts[key] > 0).map(([key, label]) => ({ key, tone: CATEGORY_TONE[key], label: label(counts[key]) }))
}

/** Local calendar day "2026-10-04" of a timestamp (browser time zone) */
export function localDay(ts) {
	const d = new Date(ts * 1000)
	return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/**
 * Upcoming deletions (preview items) by due day and, within a day, by folder – like the log.
 * Files already due form the first group ("next run"); folders are area key + parent folder,
 * so two areas with the same name stay apart.
 *
 * @param {Array<{path: string, root: string, size: number, expiresAt: number, overdue: boolean}>} items
 * @return {Array<{key: string, overdue: boolean, total: number, size: number, folders: Array<{key: string, folder: string, root: string, total: number, size: number, items: Array}>}>}
 */
export function groupUpcoming(items) {
	const days = new Map()
	for (const item of items) {
		const dayKey = item.overdue ? 'due' : localDay(item.expiresAt)
		if (!days.has(dayKey)) {
			days.set(dayKey, { key: dayKey, overdue: item.overdue, total: 0, size: 0, folders: new Map() })
		}
		const day = days.get(dayKey)
		const slash = item.path.lastIndexOf('/')
		const folder = slash < 0 ? '' : item.path.slice(0, slash)
		const folderKey = `${item.root}\n${folder}`
		if (!day.folders.has(folderKey)) {
			// the folder as shown: personal areas with the account's display name (server's displayPath)
			const shown = item.displayPath ?? item.path
			const shownSlash = shown.lastIndexOf('/')
			day.folders.set(folderKey, { key: folderKey, folder, displayFolder: shownSlash < 0 ? '' : shown.slice(0, shownSlash), accountId: item.accountId ?? null, root: item.root, total: 0, size: 0, items: [] })
		}
		const f = day.folders.get(folderKey)
		f.items.push(item)
		f.total++
		f.size += item.size
		day.total++
		day.size += item.size
	}
	return [...days.values()]
		.sort((a, b) => (a.overdue === b.overdue ? a.key.localeCompare(b.key) : a.overdue ? -1 : 1))
		.map(day => ({
			...day,
			folders: [...day.folders.values()].sort((a, b) => natural.compare(a.displayFolder, b.displayFolder) || a.root.localeCompare(b.root)),
		}))
}

/** "Account ID: <uid>" – tooltip and detail line of an account (one wording everywhere) */
export function accountIdLabel(uid) {
	return t('folder_retention', 'Account ID: {id}', { id: uid })
}

/**
 * A stored log message split so that the account it names shows with its current display name.
 * Every occurrence of the account ID becomes { text: <name>, accountId }; the rest stays text.
 * A deleted account (name null) leaves the message as it is.
 *
 * @param {string|null} message stored message
 * @param {{id: string, name: string|null, label?: string|null}|null} account the account the server found in it (label: name plus
 *   shortened ID when another account has the same name)
 * @return {Array<{text: string, accountId?: string}>}
 */
export function messageParts(message, account) {
	if (!message) {
		return []
	}
	if (!account?.id || !account.name || account.name === account.id) {
		return [{ text: message }]
	}
	// only whole occurrences: an ID "in" must not replace the "in" of "bin"
	const escaped = account.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
	const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'gu')
	const parts = []
	let last = 0
	for (const m of message.matchAll(re)) {
		if (m.index > last) {
			parts.push({ text: message.slice(last, m.index) })
		}
		parts.push({ text: account.label ?? account.name, accountId: account.id })
		last = m.index + m[0].length
	}
	if (last < message.length) {
		parts.push({ text: message.slice(last) })
	}
	return parts
}
