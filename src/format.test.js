// UI texts: as of 0.8.0, basis=created means "since upload to Nextcloud".
// Source strings are English; the German expectations go through l10n/.js-de.json –
// so the test also checks that the translation matches the previous wording.
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register, unregister } from '@nextcloud/l10n'
import { accountIdLabel, baseName, categoryOf, countChips, effectText, formatDay, groupUpcoming, localDay, messageParts, periodLabel, sourceLabel, sourceText, unblockPayload, unusualSource } from './format.js'

const de = JSON.parse(readFileSync(new URL('../l10n/.js-de.json', import.meta.url), 'utf8')).translations

describe('German (l10n/.js-de.json)', () => {
	before(() => register('folder_retention', de))
	after(() => unregister('folder_retention'))

	test('Retention period from upload to Nextcloud', () => {
		const eff = { rule: { periodUnit: 'month', periodValue: 1, basis: 'created' } }
		assert.equal(effectText(eff), 'Dateien werden 1 Monat nach Ablage in Nextcloud gelöscht.')
	})

	test('Retention period from last modification', () => {
		const eff = { rule: { periodUnit: 'week', periodValue: 2, basis: 'modified' } }
		assert.equal(effectText(eff), 'Dateien werden 2 Wochen nach der letzten Änderung gelöscht.')
	})

	test('Plain-language text with the notice, period label on the badge', () => {
		const rule = { periodUnit: 'month', periodValue: 3, basis: 'created', notify: true }
		assert.equal(effectText({ rule }), 'Dateien werden 3 Monate nach Ablage in Nextcloud gelöscht. Die Personen, die an den Dateien gearbeitet haben, werden einen Tag vor dem Löschen benachrichtigt.')
		// a 1-day rule says that its files stay a day after the notice
		assert.equal(effectText({ rule: { ...rule, periodUnit: 'day', periodValue: 1 } }),
			'Dateien werden 1 Tag nach Ablage in Nextcloud gelöscht. Bei einer Frist von 1 Tag werden die Personen, die an den Dateien gearbeitet haben, schon beim ersten Lauf benachrichtigt, die Dateien bleiben danach noch mindestens einen Tag.')
		assert.equal(effectText({ rule: { ...rule, periodUnit: 'day', periodValue: 10, notify: false } }), 'Dateien werden 10 Tage nach Ablage in Nextcloud gelöscht.')
		assert.equal(periodLabel(rule), '3 Monate')
		assert.equal(periodLabel({ periodUnit: 'day', periodValue: 1 }), '1 Tag')
		assert.equal(periodLabel({ periodUnit: 'never' }), 'Nie löschen')
	})

	test('Period sentence for 1 and 6 of each unit, as in the detail panel', () => {
		const word = { day: ['Tag', 'Tage'], week: ['Woche', 'Wochen'], month: ['Monat', 'Monate'] }
		const tail = { created: 'nach Ablage in Nextcloud', modified: 'nach der letzten Änderung' }
		for (const unit of ['day', 'week', 'month']) {
			for (const basis of ['created', 'modified']) {
				for (const [value, w] of [[1, word[unit][0]], [6, word[unit][1]]]) {
					const rule = { periodUnit: unit, periodValue: value, basis }
					assert.equal(effectText({ rule }), `Dateien werden ${value} ${w} ${tail[basis]} gelöscht.`)
				}
			}
		}
	})

	test('Never delete', () => {
		assert.equal(effectText({ rule: { periodUnit: 'never', periodValue: null } }), 'Dateien werden nie automatisch gelöscht.')
	})

	test('Sources of the reference date', () => {
		assert.equal(sourceLabel('upload'), 'Ablage in Nextcloud')
		assert.equal(sourceLabel('seen'), 'zuerst gesehen')
		assert.equal(sourceLabel('restored'), 'wiederhergestellt')
		assert.equal(sourceLabel('mtime'), 'Änderung')
		assert.equal(sourceLabel('unbekannt'), 'unbekannt')
	})

	test('Source column', () => {
		const rule = { scope: 'inherit' }
		assert.equal(sourceText({ isOwn: true, rule }, true), 'Eigene Regel · vererbt')
		assert.equal(sourceText({ isOwn: false, isDefault: true, isPersonal: true }), 'geerbt von Persönliche Ordner')
		// Do not escape folder names with special characters – Vue escapes itself
		assert.equal(sourceText({ isOwn: false, isDefault: false, sourceId: 7 }, false, () => 'A & B <x>'), 'geerbt von A & B <x>')
	})

	test('Log: counts per status group, errors first', () => {
		const chips = countChips({ deleted: 0, would_delete: 2, skipped: 1, error: 1 })
		assert.deepEqual(chips.map(c => c.label), ['1 Fehler', '2 würden gelöscht', '1 übersprungen'])
		assert.deepEqual(chips.map(c => c.tone), ['error', 'sim', 'skip'])
		assert.equal(countChips({ deleted: 1, would_delete: 1, skipped: 0, error: 0 })[1].label, '1 würde gelöscht')
		const old = countChips({ deleted: 0, would_delete: 0, superseded: 3, skipped: 0, error: 0 })
		assert.deepEqual(old.map(c => [c.label, c.tone]), [['3 überholt', 'old']])
		const notices = countChips({ deleted: 0, would_delete: 1, notified: 4, would_notify: 3, skipped: 0, error: 0 })
		assert.deepEqual(notices.map(c => [c.label, c.tone]), [['1 würde gelöscht', 'sim'], ['4 benachrichtigt', 'skip'], ['3 würden benachrichtigt', 'skip']])
	})
})

describe('English (source strings, no translation loaded)', () => {
	test('Plain-language text and badge', () => {
		assert.equal(effectText({ rule: { periodUnit: 'month', periodValue: 1, basis: 'created' } }), 'Files are deleted 1 month after upload to Nextcloud.')
		assert.equal(effectText({ rule: { periodUnit: 'week', periodValue: 2, basis: 'modified', notify: true } }),
			'Files are deleted 2 weeks after their last modification. The people who worked on the files are notified one day before deletion.')
		assert.equal(effectText({ rule: { periodUnit: 'week', periodValue: 2, basis: 'modified', notify: false } }),
			'Files are deleted 2 weeks after their last modification.')
		assert.equal(periodLabel({ periodUnit: 'day', periodValue: 5 }), '5 days')
		assert.equal(sourceLabel('upload'), 'upload to Nextcloud')
	})
})

test('Lifting a block sends only the displayed areas with timestamp', () => {
	const shown = [{ key: '5:files', label: 'Persönlich · bob', reason: 'x', at: 100 }]
	assert.deepEqual(unblockPayload(shown), { unblock: [{ key: '5:files', at: 100 }] })
	assert.deepEqual(unblockPayload([]), { unblock: [] })
})

test('Log: file name and status group like LogSummary::category()', () => {
	assert.equal(categoryOf('would_delete'), 'would_delete')
	assert.equal(categoryOf('would_delete', null), 'would_delete')
	assert.equal(categoryOf('would_delete', 1759650000), 'superseded')
	// only a simulated hit can be superseded
	assert.equal(categoryOf('deleted', 1759650000), 'deleted')
	assert.equal(categoryOf('skipped_locked'), 'skipped')
	assert.equal(categoryOf('notified'), 'notified')
	assert.equal(categoryOf('would_notify'), 'would_notify')
	assert.equal(categoryOf('deleted_final'), 'error')
	assert.equal(categoryOf('something_new'), 'error')
	assert.equal(baseName('Team/Drafts/a.txt'), 'a.txt')
	assert.equal(baseName('a.txt'), 'a.txt')
})

test('Log: reference source only when deviating from the normal case', () => {
	assert.equal(unusualSource('upload'), false)
	assert.equal(unusualSource('mtime'), false)
	for (const src of ['seen', 'restored', 'created']) {
		assert.equal(unusualSource(src), true, src)
	}
})

test('Log: day without time zone shift', () => {
	// "2026-10-04" is a day in the instance time zone; new Date('2026-10-04') would be UTC midnight
	assert.match(formatDay('2026-10-04'), /4/)
	assert.doesNotMatch(formatDay('2026-10-04'), /3/)
})

test('upcoming deletions: already due first, then by day; folders by area and parent folder', () => {
	const at = (day, hour) => Math.floor(new Date(`${day}T${hour}:00:00`).getTime() / 1000)
	const item = (path, root, day, overdue = false, size = 10) => ({ path, root, size, expiresAt: at(day, '10'), overdue })
	const groups = groupUpcoming([
		item('Team/Folder 10/a.pdf', 'r1', '2026-10-09'),
		item('Team/Folder 2/b.pdf', 'r1', '2026-10-09', false, 5),
		item('Archive/c.pdf', 'r2', '2026-10-07'),
		item('Archive/d.pdf', 'r3', '2026-10-07'),
		item('old.txt', 'r1', '2026-10-01', true),
		item('Team/Folder 2/e.pdf', 'r1', '2026-10-09', false, 7),
	])
	assert.deepEqual(groups.map(g => [g.key, g.total, g.size]), [['due', 1, 10], ['2026-10-07', 2, 20], ['2026-10-09', 3, 22]])
	assert.deepEqual(groups[0].folders.map(f => f.folder), [''])
	assert.deepEqual(groups[1].folders.map(f => [f.folder, f.root]), [['Archive', 'r2'], ['Archive', 'r3']], 'same name, different area')
	assert.deepEqual(groups[2].folders.map(f => [f.folder, f.total, f.size]), [['Team/Folder 2', 2, 12], ['Team/Folder 10', 1, 10]], 'natural order')
	assert.equal(localDay(at('2026-10-09', '23')), '2026-10-09')
	assert.deepEqual(groupUpcoming([]), [])
})

const HEX = 'a3f9e1b2c4d5e6f708192a3b4c5d6e7f'

test('messageParts: every occurrence of the account ID becomes its display name', () => {
	const msg = `In den Papierkorb verschoben über Konto ${HEX} (Papierkorb/Aktivität nennen ${HEX} als Löschenden; gelöscht hat folder_retention)`
	const parts = messageParts(msg, { id: HEX, name: 'Anna Müller' })
	assert.equal(parts.map(p => p.text).join(''), 'In den Papierkorb verschoben über Konto Anna Müller (Papierkorb/Aktivität nennen Anna Müller als Löschenden; gelöscht hat folder_retention)')
	assert.deepEqual(parts.filter(p => p.accountId).map(p => p.accountId), [HEX, HEX])
})

test('messageParts: deleted account or no account leaves the message as it is', () => {
	const msg = 'Moved to the trash bin via account gone (trash bin/activity name gone as the deleting user; folder_retention deleted it)'
	assert.deepEqual(messageParts(msg, { id: 'gone', name: null }), [{ text: msg }])
	assert.deepEqual(messageParts(msg, null), [{ text: msg }])
	assert.deepEqual(messageParts(null, null), [])
})

test('messageParts: only whole occurrences – ID "in" does not touch "bin"', () => {
	const parts = messageParts('Moved to the trash bin via account in (trash bin/activity name in as the deleting user)', { id: 'in', name: 'Ina' })
	assert.equal(parts.map(p => p.text).join(''), 'Moved to the trash bin via account Ina (trash bin/activity name Ina as the deleting user)')
})

test('messageParts: a display name with markup stays text', () => {
	const parts = messageParts('via account bob.', { id: 'bob', name: '<img src=x onerror=alert(1)>' })
	assert.deepEqual(parts, [{ text: 'via account ' }, { text: '<img src=x onerror=alert(1)>', accountId: 'bob' }, { text: '.' }])
})

test('accountIdLabel in German', () => {
	register('folder_retention', de)
	try {
		assert.equal(accountIdLabel(HEX), `Konto-ID: ${HEX}`)
	} finally {
		unregister('folder_retention')
	}
})

test('groupUpcoming: folder groups show the display path and keep the account ID', () => {
	const groups = groupUpcoming([
		{ path: `Persönlich · ${HEX}/Docs/a.pdf`, displayPath: 'Persönlich · Anna Müller/Docs/a.pdf', accountId: HEX, root: 'r1', size: 1, expiresAt: 0, overdue: true },
		{ path: 'Team/b.pdf', root: 'r2', size: 1, expiresAt: 0, overdue: true },
	])
	const [anna, team] = groups[0].folders
	assert.equal(anna.displayFolder, 'Persönlich · Anna Müller/Docs')
	assert.equal(anna.folder, `Persönlich · ${HEX}/Docs`)
	assert.equal(anna.accountId, HEX)
	assert.equal(team.displayFolder, 'Team')
	assert.equal(team.accountId, null)
})

test('messageParts: a name two accounts share is shown with its shortened ID (label)', () => {
	const parts = messageParts(`via account ${HEX}.`, { id: HEX, name: 'Anna Müller', label: 'Anna Müller (a3f9e1b2…)' })
	assert.equal(parts.map(p => p.text).join(''), 'via account Anna Müller (a3f9e1b2…).')
})
