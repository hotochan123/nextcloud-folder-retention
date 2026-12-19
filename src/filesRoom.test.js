import assert from 'node:assert/strict'
import { test } from 'node:test'
import { COMPACT_MIN, FULL_MIN, MINIMAL_MIN, cssString, roomFor, roomStyle, shortStyle } from './filesRoom.js'

test('roomFor: steps at the limits', () => {
	assert.equal(roomFor(FULL_MIN), 'full')
	assert.equal(roomFor(FULL_MIN + 400), 'full')
	assert.equal(roomFor(FULL_MIN - 1), 'compact')
	assert.equal(roomFor(COMPACT_MIN), 'compact')
	assert.equal(roomFor(COMPACT_MIN - 1), 'minimal')
	assert.equal(roomFor(300, true), 'tight')
})

test('roomFor: unknown width keeps everything visible', () => {
	assert.equal(roomFor(0), 'full')
	assert.equal(roomFor(NaN), 'full')
	assert.equal(roomFor(undefined), 'full')
})

test('cssString escapes quotes, backslashes and line breaks', () => {
	assert.equal(cssString('Retention: 30 days'), '"Retention: 30 days"')
	assert.equal(cssString('a"b\\c'), '"a\\"b\\\\c"')
	assert.equal(cssString('a\nb'), '"a\\a b"')
	assert.equal(cssString('⌛ 2 w'), '"⌛ 2 w"')
})

test('roomStyle hides exactly the named tags in compact and minimal', () => {
	const css = roomStyle(['Retention: 30 days', '⌛ ∞', 'Say "hi"'])
	assert.match(css, /:root\[data-folder-retention-room="compact"\] \.files-list__system-tag\[data-systemtag-name="Retention: 30 days"\]/)
	assert.match(css, /:root\[data-folder-retention-room="minimal"\] \.files-list__system-tag\[data-systemtag-name="⌛ ∞"\]/)
	assert.ok(css.includes('[data-systemtag-name="Say \\"hi\\""]'))
	assert.ok(!css.includes('room="full"'))
	// no selector that would catch every tag
	assert.ok(!/files-list__system-tag\s*[,{]/.test(css))
})

test('roomStyle without names: no tag rule, the icon-only date still applies', () => {
	for (const names of [[], undefined, null, ['', 42]]) {
		const css = roomStyle(names)
		assert.ok(!css.includes('files-list__system-tag'))
		assert.match(css, /room="minimal"\] \.files-list__row-action--inline\.files-list__row-action-folder_retention-deletion-date \.button-vue__text/)
	}
})

test('roomStyle drops the tag slot only when no foreign tag is visible in it', () => {
	const css = roomStyle(['Retention: 30 days'])
	assert.ok(css.includes(':root[data-folder-retention-room="compact"] .files-list__row-action-system-tags:has([data-systemtag-name]):not(:has(.files-list__system-tag:not(.hidden-visually):not([data-systemtag-name="Retention: 30 days"])))'))
	assert.ok(!css.includes('room="full"'))
})

test('roomFor: below MINIMAL_MIN the date leaves the row', () => {
	assert.equal(roomFor(MINIMAL_MIN), 'minimal')
	assert.equal(roomFor(MINIMAL_MIN - 1, true), 'tight')
	assert.equal(roomFor(520, true), 'tight')
})

test('roomStyle: tight hides tags and the inline date only, never the menu entry', () => {
	const css = roomStyle(['Retention: 30 days'])
	assert.ok(css.includes(':root[data-folder-retention-room="tight"] .files-list__system-tag[data-systemtag-name="Retention: 30 days"]'))
	assert.match(css, /:root\[data-folder-retention-room="tight"\] \.files-list__row-action--inline\.files-list__row-action-folder_retention-deletion-date \{/)
	// every rule on the date is bound to the inline action
	for (const line of css.split('\n').filter((l) => l.includes('folder_retention-deletion-date'))) {
		assert.ok(line.includes('.files-list__row-action--inline.files-list__row-action-folder_retention-deletion-date'), line)
	}
})

test('roomFor: tight only with the sidebar open, else narrow (job 671)', () => {
	// a narrow window or split screen without the sidebar: "narrow", the clock icon stays in the row
	assert.equal(roomFor(599, false), 'narrow')
	assert.equal(roomFor(512, false), 'narrow')
	assert.equal(roomFor(300), 'narrow')
	assert.equal(roomFor(599, true), 'tight')
	assert.equal(roomFor(MINIMAL_MIN, true), 'minimal')
	// only a boolean true counts as open
	assert.equal(roomFor(520, 'yes'), 'narrow')
	// the upper limits do not depend on the sidebar
	for (const open of [true, false]) {
		assert.equal(roomFor(COMPACT_MIN, open), 'compact')
		assert.equal(roomFor(COMPACT_MIN - 1, open), 'minimal')
		assert.equal(roomFor(FULL_MIN, open), 'full')
		assert.equal(roomFor(FULL_MIN - 1, open), 'compact')
		assert.equal(roomFor(0, open), 'full')
	}
})

test('roomStyle: narrow and tight hide the Modified column of the list, no other step does (job 671)', () => {
	for (const names of [['Retention: 30 days'], []]) {
		const css = roomStyle(names)
		const mtime = css.split('\n').filter((l) => l.includes('files-list__row-mtime'))
		assert.deepEqual(mtime, [
			':root[data-folder-retention-room="narrow"] .files-list .files-list__row-mtime,',
			':root[data-folder-retention-room="tight"] .files-list .files-list__row-mtime {',
		])
	}
})

test('roomStyle: narrow keeps the clock icon without its text and hides the app tags (job 671)', () => {
	const css = roomStyle(['Retention: 30 days'])
	const date = '.files-list__row-action--inline.files-list__row-action-folder_retention-deletion-date'
	assert.ok(css.includes(`:root[data-folder-retention-room="narrow"] ${date} .button-vue__text`))
	// only tight takes the whole date out of the row
	assert.ok(!css.includes(`:root[data-folder-retention-room="narrow"] ${date} {`))
	assert.ok(!css.includes(`:root[data-folder-retention-room="narrow"] ${date},`))
	assert.ok(css.includes(':root[data-folder-retention-room="narrow"] .files-list__system-tag[data-systemtag-name="Retention: 30 days"]'))
	assert.ok(css.includes(':root[data-folder-retention-room="narrow"] .files-list__row-action-system-tags:has('))
})

test('shortStyle: one rule per file id, only in minimal, on the inline badge (job 686)', () => {
	const css = shortStyle(new Map([[12, 'Due'], ['345', '27.12.']]))
	const rules = css.split('\n').filter((l) => l.endsWith('::after {'))
	assert.equal(rules.length, 2)
	for (const rule of rules) {
		assert.ok(rule.startsWith(':root[data-folder-retention-room="minimal"] [data-cy-files-list-row-fileid="'), rule)
		assert.ok(rule.includes('.files-list__row-action--inline.files-list__row-action-folder_retention-deletion-date'), rule)
	}
	assert.ok(css.includes('[data-cy-files-list-row-fileid="12"]'))
	assert.ok(css.includes('content: "27.12.";'))
	for (const other of ['full', 'compact', 'narrow', 'tight']) {
		assert.ok(!css.includes(`room="${other}"`), other)
	}
})

test('shortStyle: escapes the text and drops ids that are not digits', () => {
	const css = shortStyle([[1, 'a"b\\c'], ['1"] *', 'x'], ['', 'y'], [-3, 'z'], [7, ''], [8, null]])
	assert.equal(css.split('\n').filter((l) => l.endsWith('::after {')).length, 1)
	assert.ok(css.includes('content: "a\\"b\\\\c";'), css)
	assert.equal(shortStyle(new Map()), '')
	assert.equal(shortStyle(undefined), '')
})
