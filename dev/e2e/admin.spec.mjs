/**
 * SPDX-FileCopyrightText: 2026 hotochan123
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * Admin settings page: E01 set a rule, E02 change it, E03 preview, E04 Upcoming, E05 Log with
 * filters and CSV export, E06 simulation mode, E08 theme (admin page part); Team folders: E09 a rule,
 * E10 the default rule for Team folders, E12 Upcoming and Log; E21 tree names on a phone;
 * E22 Save of the pinned panel at the top of the page; E23 the tabs of Deletions whole and reached by wheel and swipe;
 * E24 the head of the preview with a long folder name; E25 the preview of affected files as cards on the phone,
 * its end and Close reached by wheel and swipe; E26 Esc closes the preview from its time span field;
 * E27 the expand chevron in the middle of its button and on one line with the folder icon; E28 cards or table by
 * the dialog's width, no sideways scroll at window widths 705–1366.
 * Seed (dev/e2e/run.sh), per project p: alice's E2E-p/Rules (no rule), E2E-p/Due/old-p.pdf
 * (400 days, rule 30 days → due, in the log as "would delete"), E2E-p/Soon/soon-p.txt (due in 2 days).
 */
import fs from 'node:fs'
import {
	ADMIN_PASS, ADMIN_URL, asUser, confirmPassword, contrast, expect, expectTheme, forcePasswordPrompt,
	needTeamFolders, passwordDialog, press, test,
} from './lib/fixtures.mjs'

async function openAdmin(page) {
	await page.goto(ADMIN_URL)
	await expect(page.locator('.fr-tree__list')).toBeVisible()
}

/** Expand the whole tree and select alice's folder E2E-<project>/<sub>. */
async function selectFolder(page, project, sub) {
	await press(page, page.getByRole('button', { name: 'Expand all' }))
	const name = page.locator(`button.fr-name[title$="/E2E-${project}/${sub}"]`)
	await expect(name).toHaveCount(1)
	await press(page, name)
	await expect(page.locator('#fr-detail-title')).toHaveText(sub)
	return name
}

/** Saved rule of alice's folder E2E-<project>/<sub>, through the admin API in the page's session. */
async function savedRule(page, project, sub) {
	return page.evaluate(async (suffix) => {
		const head = { requesttoken: window.OC.requestToken }
		const rules = await (await fetch('/index.php/apps/folder_retention/api/rules', { headers: head })).json()
		return rules.find(r => r.path && r.path.endsWith(suffix)) ?? null
	}, `/E2E-${project}/${sub}`)
}

/** Open every <details> of the panel (they re-render after a reload) until `target` is visible. */
async function openAllUntil(panel, target) {
	await expect(async () => {
		await panel.locator('details').evaluateAll(ds => ds.forEach(d => { d.open = true }))
		await expect(target).toBeVisible({ timeout: 1000 })
	}).toPass({ timeout: 15_000 })
}

/**
 * On the laptop every table of the panel fits its scroll box (no column hidden behind a sideways
 * scroll); on narrower screens the tables may scroll, the file names stay visible (checked by the cases).
 */
async function expectTablesFitOnLaptop(panel) {
	if (!test.info().project.name.startsWith('laptop')) {
		return
	}
	const sizes = await panel.locator('table').evaluateAll(ts => ts.map(t => [t.scrollWidth, t.parentElement.clientWidth]))
	expect(sizes.length).toBeGreaterThan(0)
	for (const [table, box] of sizes) {
		expect(table, `table ${table} px in a ${box} px box`).toBeLessThanOrEqual(box)
	}
}

function selectTab(page, name) {
	return press(page, page.getByRole('tab', { name }))
}

asUser('admin')

test('E01 set a folder rule', async ({ page, project }) => {
	await openAdmin(page)
	await selectFolder(page, project, 'Rules')
	await press(page, page.locator('.fr-detail').getByRole('button', { name: '2 weeks', exact: true }))
	await forcePasswordPrompt(page)
	await press(page, page.locator('.fr-detail').getByRole('button', { name: 'Save', exact: true }))
	await confirmPassword(page)
	await expect(page.locator('.fr-unsaved')).toHaveCount(0)

	await openAdmin(page)
	const row = (await selectFolder(page, project, 'Rules')).locator('xpath=ancestor::div[contains(@class,"fr-row")]')
	await expect(row.locator('.fr-row__badge')).toContainText('2 weeks')
	const rule = await savedRule(page, project, 'Rules')
	expect(rule).toMatchObject({ periodValue: 2, periodUnit: 'week' })
})

test('E02 change the folder rule, discard an unsaved change', async ({ page, project }) => {
	await openAdmin(page)
	await selectFolder(page, project, 'Rules')
	const detail = page.locator('.fr-detail')
	await detail.locator('#fr-custom-value').fill('3')
	await detail.locator('#fr-custom-value').press('Tab')
	await detail.getByRole('combobox', { name: 'Unit' }).selectOption('day')
	await press(page, detail.getByRole('button', { name: 'Last modification' }))
	await forcePasswordPrompt(page)
	await press(page, detail.getByRole('button', { name: 'Save', exact: true }))
	await confirmPassword(page)
	await expect(page.locator('.fr-unsaved')).toHaveCount(0)

	await openAdmin(page)
	await selectFolder(page, project, 'Rules')
	expect(await savedRule(page, project, 'Rules')).toMatchObject({ periodValue: 3, periodUnit: 'day', basis: 'modified' })
	await expect(detail.getByRole('button', { name: 'Last modification' })).toHaveAttribute('aria-pressed', 'true')

	// an unsaved change, then Discard → the saved state is back
	await press(page, detail.getByRole('button', { name: '1 week', exact: true }))
	await expect(page.locator('.fr-unsaved')).toBeVisible()
	await press(page, detail.getByRole('button', { name: 'Discard' }))
	await expect(page.locator('.fr-unsaved')).toHaveCount(0)
	await expect(detail.locator('#fr-custom-value')).toHaveValue('3')
	expect(await savedRule(page, project, 'Rules')).toMatchObject({ periodValue: 3, periodUnit: 'day' })
})

test('E15 notify switch: saves notify, the description says so, a 1-day rule explains the later deletion', async ({ page, project }) => {
	await openAdmin(page)
	await selectFolder(page, project, 'Rules')
	const detail = page.locator('.fr-detail')
	await press(page, detail.getByRole('button', { name: '2 weeks', exact: true }))
	const notify = detail.getByRole('checkbox', { name: 'Notify the people who worked on the files one day before deletion' })
	await expect(notify).not.toBeChecked()
	await press(page, detail.locator('.fr-notify').getByText('Notify the people who worked on the files one day before deletion'))
	await expect(notify).toBeChecked()
	await expect(detail).toContainText('The people who worked on the files are notified one day before deletion.')
	await detail.getByRole('button', { name: 'Save', exact: true }).scrollIntoViewIfNeeded()
	await shot(page, 'E15-1-notify-on')
	try {
		await forcePasswordPrompt(page)
		await press(page, detail.getByRole('button', { name: 'Save', exact: true }))
		await confirmPassword(page)
		await expect(page.locator('.fr-unsaved')).toHaveCount(0)
		expect(await savedRule(page, project, 'Rules')).toMatchObject({ periodValue: 2, periodUnit: 'week', notify: true })

		// 1 day: the rule description says the files stay a day after the notice
		await openAdmin(page)
		await selectFolder(page, project, 'Rules')
		await expect(notify).toBeChecked()
		await press(page, detail.getByRole('button', { name: '1 day', exact: true }))
		await expect(detail).toContainText('so files stay at least one day after that.')
		await detail.getByRole('button', { name: 'Save', exact: true }).scrollIntoViewIfNeeded()
		await shot(page, 'E15-2-one-day')
		// another period: the 1-day sentence goes at once
		await press(page, detail.getByRole('button', { name: '1 week', exact: true }))
		await expect(detail).not.toContainText('so files stay at least one day after that.')
		await expect(detail).toContainText('The people who worked on the files are notified one day before deletion.')
	} finally {
		// back to no rule-level notify for the other tests
		await openAdmin(page)
		await selectFolder(page, project, 'Rules')
		const rule = await savedRule(page, project, 'Rules')
		await page.evaluate(async ({ pass, r }) => {
			const head = { requesttoken: window.OC.requestToken, 'Content-Type': 'application/json' }
			await fetch('/index.php/login/confirm', { method: 'POST', headers: head, body: JSON.stringify({ password: pass }) })
			await fetch(`/index.php/apps/folder_retention/api/rules/${r.folderId}`, {
				method: 'PUT',
				headers: head,
				body: JSON.stringify({ periodUnit: r.periodUnit, periodValue: r.periodValue, scope: r.scope, basis: r.basis, notify: false }),
			})
		}, { pass: ADMIN_PASS, r: rule })
	}
})

test('E03 preview of affected files', async ({ page, project }) => {
	await openAdmin(page)
	await selectFolder(page, project, 'Due')
	await press(page, page.getByRole('button', { name: 'Show affected files' }))
	// the dialog is called "Affected files"; the folder stands in its first line (E24)
	const dialog = page.getByRole('dialog', { name: /^Affected files$/ })
	await expect(dialog).toBeVisible()
	await expect(dialog.locator('.fr-preview__folder')).toHaveText('Folder “Due”')
	const row = dialog.locator('[data-file-id]:visible', { hasText: `old-${project}.pdf` })
	await expect(row).toBeVisible()
	await expect(row).toContainText('30 days')
	if (test.info().project.use.hasTouch) {
		await press(page, dialog.getByRole('button', { name: 'Close' }).first())
	} else {
		await page.keyboard.press('Escape')
	}
	await expect(dialog).toBeHidden()
})

/*
 * E26 (keyboard only): Esc closes the preview while its "Time span" field has the focus, as it has right after
 * opening. Nextcloud's hotkeys ignore keys typed into a form field, so NcDialog's own Esc never fired there.
 */
test('E26 Esc closes the preview while the time span field has the focus', async ({ page, project }) => {
	test.skip(!!test.info().project.use.hasTouch, 'keyboard case; touch closes with the close button (E03)')
	await openAdmin(page)
	await selectFolder(page, project, 'Due')
	const open = page.getByRole('button', { name: 'Show affected files' })
	const dialog = page.getByRole('dialog', { name: /^Affected files$/ })
	const span = dialog.getByRole('combobox', { name: 'Time span' })

	// right after opening by keyboard: Esc on the focused field
	await open.focus()
	await page.keyboard.press('Enter')
	await expect(dialog).toBeVisible()
	await expect(dialog.locator('[data-file-id]:visible', { hasText: `old-${project}.pdf` })).toBeVisible()
	if (!await span.evaluate(el => el === document.activeElement)) {
		// the state the user reported: the field holds the focus
		await span.focus()
	}
	await expect(span).toBeFocused()
	await page.keyboard.press('Escape')
	await expect(dialog).toBeHidden()
	await expect(open, 'the focus goes back to the button that opened the preview').toBeFocused()

	// again: change the time span with the arrow key (list closed), then Esc
	await page.keyboard.press('Enter')
	await expect(dialog).toBeVisible()
	await span.focus()
	await expect(span).toHaveValue('7')
	await page.keyboard.press('ArrowDown')
	await expect(span).toHaveValue('30')
	await expect(dialog.locator('[data-file-id]:visible', { hasText: `old-${project}.pdf` })).toBeVisible()
	await page.keyboard.press('Escape')
	await expect(dialog).toBeHidden()
	await expect(open).toBeFocused()
})

test('E04 Upcoming: time span and search', async ({ page, project }) => {
	await openAdmin(page)
	const tab = page.getByRole('tab', { name: 'Upcoming' })
	if (test.info().project.use.hasTouch) {
		await selectTab(page, 'Upcoming')
	} else {
		// keyboard: focus the active tab, arrow to the other one
		await page.getByRole('tab', { selected: true }).focus()
		if (await tab.getAttribute('aria-selected') !== 'true') {
			await page.keyboard.press('ArrowRight')
		}
	}
	await expect(tab).toHaveAttribute('aria-selected', 'true')
	const panel = page.locator('#fr-tabpanel-upcoming')
	const span = panel.getByRole('combobox', { name: 'Time span' })
	const search = panel.getByRole('searchbox', { name: 'File contains' })

	// only this project's files, so parallel projects do not matter
	await search.fill(project)
	await search.press('Enter')
	await span.selectOption('7')
	await openAllUntil(panel, panel.getByText(`soon-${project}.txt`))
	await expectTablesFitOnLaptop(panel)
	await expect(panel.getByText(`old-${project}.pdf`)).toBeVisible()

	await span.selectOption('0')
	await expect(panel.locator('p[role="status"]', { hasText: 'Loading' })).toHaveCount(0)
	await openAllUntil(panel, panel.getByText(`old-${project}.pdf`))
	await expect(panel.getByText(`soon-${project}.txt`)).toHaveCount(0)
	// the search keeps other projects' files out
	await expect(panel.getByText(/(old|soon)-(laptop|tablet|phone)-(light|dark)/)).toHaveText(new Array(1).fill(`old-${project}.pdf`))
})

test('E05 Log: filters and CSV export', async ({ page, project }) => {
	await openAdmin(page)
	await selectTab(page, 'Log')
	const panel = page.locator('#fr-tabpanel-log')
	await expect(panel.locator('.fr-day').first()).toBeVisible()

	const status = panel.getByRole('combobox', { name: 'Status' })
	const search = panel.getByRole('searchbox', { name: 'File contains' })
	// all states first: the table then has its status column too, the widest layout
	await search.fill(`old-${project}`)
	await search.press('Enter')
	await openAllUntil(panel, panel.getByText(`old-${project}.pdf`).first())
	await expectTablesFitOnLaptop(panel)
	await status.selectOption('would_delete')
	await openAllUntil(panel, panel.getByText(`old-${project}.pdf`).first())
	await expect(panel.getByText(/(old|soon)-(laptop|tablet|phone)-(light|dark)/).filter({ hasNotText: project })).toHaveCount(0)

	const downloading = page.waitForEvent('download')
	await press(page, panel.getByRole('button', { name: 'Export CSV' }))
	const download = await downloading
	const csv = fs.readFileSync(await download.path(), 'utf8').replace(/^\uFEFF/, '')
	const lines = csv.trim().split(/\r?\n/)
	expect(lines[0]).toMatch(/[;,]/)
	expect(lines[0]).not.toContain(`old-${project}`)
	expect(csv).toContain(`old-${project}.pdf`)

	await status.selectOption('deleted')
	await expect(panel.getByText('No entries for these filters.')).toBeVisible()
})

test('E06 simulation mode', async ({ page, project }) => {
	await openAdmin(page)
	const sw = page.getByRole('switch', { name: /Simulation mode – delete nothing/ })
		.or(page.getByRole('checkbox', { name: /Simulation mode – delete nothing/ }))
	const simBanner = page.getByText('Simulation mode active.', { exact: true })
	await sw.scrollIntoViewIfNeeded()
	await expect(sw).toBeVisible()
	await expect(simBanner).toBeVisible()
	await expect(sw).toBeChecked()
	// the mode is global: only one project switches it, the others check it can be reached
	if (project !== 'laptop-light') {
		await expect(sw).toBeInViewport()
		return
	}
	const label = page.getByText('Simulation mode – delete nothing, only log', { exact: true })
	try {
		// cancel the password dialog → stays on
		await forcePasswordPrompt(page)
		await press(page, label)
		const dialog = passwordDialog(page)
		await expect(dialog).toBeVisible()
		await press(page, dialog.getByRole('button', { name: 'Close' }).first())
		await expect(dialog).toBeHidden()
		await expect(sw).toBeChecked()
		await expect(simBanner).toBeVisible()

		// off with the password → deletion active
		await forcePasswordPrompt(page)
		await press(page, label)
		await confirmPassword(page)
		await expect(page.getByText('Deletion active.', { exact: true })).toBeVisible()
		await expect(sw).not.toBeChecked()

		// back on
		await forcePasswordPrompt(page)
		await press(page, label)
		await confirmPassword(page)
		await expect(simBanner).toBeVisible()
		await expect(sw).toBeChecked()
	} finally {
		// never leave the shared stack in deletion mode
		await page.evaluate(async (pass) => {
			const head = { requesttoken: window.OC.requestToken, 'Content-Type': 'application/json' }
			await fetch('/index.php/login/confirm', { method: 'POST', headers: head, body: JSON.stringify({ password: pass }) })
			await fetch('/index.php/apps/folder_retention/api/settings', { method: 'PUT', headers: head, body: JSON.stringify({ simulation: true }) })
		}, ADMIN_PASS)
	}
})

test('E08 admin page: theme and heading contrast', async ({ page }) => {
	await openAdmin(page)
	const bg = await expectTheme(page)
	const heading = page.locator('.fr-main > h2')
	await expect(heading).toBeVisible()
	const color = await heading.evaluate(h => getComputedStyle(h).color)
	expect(contrast(color, bg), `heading ${color} on ${bg}`).toBeGreaterThanOrEqual(4.5)
})

// ------------------------------------------------------------------ Team folders
// Seed (dev/e2e/run.sh), per project p, with groupfolders: Team folder Team-p (alice is a member)
// with Rules/team-a.txt (no rule) and Due/team-due-p.pdf (400 days, rule 30 days → due, in the log).

/** Expand the whole tree and select the Team folder's subfolder Team-<project>/<sub>. */
async function selectTeamFolder(page, project, sub) {
	await press(page, page.getByRole('button', { name: 'Expand all' }))
	const name = page.locator(`button.fr-name[title="Team-${project}/${sub}"]`)
	await expect(name).toHaveCount(1)
	await press(page, name)
	await expect(page.locator('#fr-detail-title')).toHaveText(sub)
	return name
}

/** Saved rules through the admin API in the page's session. */
async function savedRules(page) {
	return page.evaluate(async () => {
		const head = { requesttoken: window.OC.requestToken }
		return (await fetch('/index.php/apps/folder_retention/api/rules', { headers: head })).json()
	})
}

const treeRow = (name) => name.locator('xpath=ancestor::div[contains(@class,"fr-row")]')

test('E09 set a rule on a Team folder', async ({ page, project }) => {
	needTeamFolders()
	await openAdmin(page)
	await selectTeamFolder(page, project, 'Rules')
	await press(page, page.locator('.fr-detail').getByRole('button', { name: '2 weeks', exact: true }))
	await forcePasswordPrompt(page)
	await press(page, page.locator('.fr-detail').getByRole('button', { name: 'Save', exact: true }))
	await confirmPassword(page)
	await expect(page.locator('.fr-unsaved')).toHaveCount(0)

	await openAdmin(page)
	const name = await selectTeamFolder(page, project, 'Rules')
	await expect(treeRow(name).locator('.fr-row__badge')).toContainText('2 weeks')
	const rule = (await savedRules(page)).find(r => r.path === `Team-${project}/Rules`)
	expect(rule).toMatchObject({ periodValue: 2, periodUnit: 'week' })
})

test('E10 change the default rule for Team folders', async ({ page, project }) => {
	needTeamFolders()
	await openAdmin(page)
	const before = (await savedRules(page)).find(r => r.isDefault)
	expect(before).toBeTruthy()
	// a preset that differs from the saved default rule
	const [label, want] = before.periodUnit === 'month' && before.periodValue === 1
		? ['2 weeks', { periodValue: 2, periodUnit: 'week' }]
		: ['1 month', { periodValue: 1, periodUnit: 'month' }]
	try {
		await press(page, page.locator('button.fr-name[title="Default rule · all other files"]'))
		await expect(page.locator('#fr-detail-title')).toHaveText('Default rule')
		await press(page, page.locator('.fr-detail').getByRole('button', { name: label, exact: true }))
		await forcePasswordPrompt(page)
		await press(page, page.locator('.fr-detail').getByRole('button', { name: 'Save', exact: true }))
		await confirmPassword(page)
		await expect(page.locator('.fr-unsaved')).toHaveCount(0)

		await openAdmin(page)
		expect((await savedRules(page)).find(r => r.isDefault)).toMatchObject(want)
		// the Team folder root has no rule of its own: it shows the new default rule
		const root = page.locator(`button.fr-name[title="Team-${project}"]`)
		await expect(root).toHaveCount(1)
		await expect(treeRow(root).locator('.fr-row__badge')).toContainText(label)
	} finally {
		// the default rule is global: always put the saved one back
		await page.evaluate(async ({ pass, rule }) => {
			const head = { requesttoken: window.OC.requestToken, 'Content-Type': 'application/json' }
			await fetch('/index.php/login/confirm', { method: 'POST', headers: head, body: JSON.stringify({ password: pass }) })
			const res = await fetch('/index.php/apps/folder_retention/api/rules/default', {
				method: 'PUT',
				headers: head,
				body: JSON.stringify({ periodUnit: rule.periodUnit, periodValue: rule.periodValue, scope: rule.scope, basis: rule.basis, notify: rule.notify }),
			})
			if (!res.ok) {
				throw new Error(`restoring the default rule failed: ${res.status}`)
			}
		}, { pass: ADMIN_PASS, rule: before })
	}
	expect((await savedRules(page)).find(r => r.isDefault)).toMatchObject({ periodUnit: before.periodUnit, periodValue: before.periodValue })
})

test('E12 Upcoming and Log show the Team folder', async ({ page, project }) => {
	needTeamFolders()
	const file = `team-due-${project}.pdf`
	await openAdmin(page)
	await selectTab(page, 'Upcoming')
	const upcoming = page.locator('#fr-tabpanel-upcoming')
	const search = upcoming.getByRole('searchbox', { name: 'File contains' })
	await search.fill(`team-due-${project}`)
	await search.press('Enter')
	await upcoming.getByRole('combobox', { name: 'Time span' }).selectOption('0')
	await expect(upcoming.locator('p[role="status"]', { hasText: 'Loading' })).toHaveCount(0)
	await openAllUntil(upcoming, upcoming.getByText(file))
	await expect(upcoming.locator('details.fr-folder', { has: page.getByText(file) }).locator('.fr-group__name'))
		.toContainText(`Team-${project}`)

	await selectTab(page, 'Log')
	const log = page.locator('#fr-tabpanel-log')
	await expect(log.locator('.fr-day').first()).toBeVisible()
	const logSearch = log.getByRole('searchbox', { name: 'File contains' })
	await logSearch.fill(`team-due-${project}`)
	await logSearch.press('Enter')
	await log.getByRole('combobox', { name: 'Status' }).selectOption('would_delete')
	await openAllUntil(log, log.getByText(file).first())
	await expect(log.locator('details.fr-folder', { has: page.getByText(file) }).first().locator('.fr-group__name'))
		.toContainText(`Team-${project}`)
})

// Seed (dev/e2e/run.sh): accounts with long hex IDs as OIDC logins create them; OIDC_A and OIDC_B
// are both "Anna Müller", OIDC_C is "Projektarchiv". Anna has Akten/akte-hex.pdf (due) and an old
// real log entry "… via account <OIDC_A> …" for Akten/geloescht-hex.pdf.
const OIDC_A = 'a3f9e1b2c4d5e6f708192a3b4c5d6e7f'
const OIDC_C = 'c0ffee00c0ffee00c0ffee00c0ffee00'
const ANNA_A = 'Personal · Anna Müller (a3f9e1b2…)'
const ANNA_B = 'Personal · Anna Müller (b77c04d1…)'


/** Rows of a semicolon CSV with "…" quoting ("" inside), as the export writes it */
function csvRows(text) {
	const rows = [[]]
	let cell = ''
	let quoted = false
	for (let i = 0; i < text.length; i++) {
		const ch = text[i]
		if (quoted) {
			if (ch === '"' && text[i + 1] === '"') {
				cell += '"'
				i++
			} else if (ch === '"') {
				quoted = false
			} else {
				cell += ch
			}
		} else if (ch === '"') {
			quoted = true
		} else if (ch === ';') {
			rows.at(-1).push(cell)
			cell = ''
		} else if (ch === '\n') {
			rows.at(-1).push(cell.replace(/\r$/, ''))
			cell = ''
			rows.push([])
		} else {
			cell += ch
		}
	}
	rows.at(-1).push(cell)
	return rows.filter(r => r.length > 1)
}
/** Screenshot for the build's walk-through (dev/e2e/out/shots/) */
async function shot(page, name) {
	const dir = `${process.env.E2E_OUT || 'out'}/shots`
	fs.mkdirSync(dir, { recursive: true })
	await page.screenshot({ path: `${dir}/${test.info().project.name}-${name}.png`, fullPage: false })
}

test('E13 accounts are named by display name: tree, details, log, CSV, Upcoming', async ({ page }) => {
	await openAdmin(page)
	await press(page, page.getByRole('button', { name: 'Expand all' }))
	const tree = page.locator('.fr-tree__list')
	const annaA = tree.locator('button.fr-name', { hasText: ANNA_A })
	const annaB = tree.locator('button.fr-name', { hasText: ANNA_B })
	await expect(annaA).toHaveCount(1)
	await expect(annaB).toHaveCount(1)
	await expect(annaA).toHaveAttribute('title', `${ANNA_A}\nAccount ID: ${OIDC_A}`)
	// account names wrap instead of being cut (L2): the whole label incl. the shortened ID is visible, nothing clipped
	for (const twin of [annaA, annaB]) {
		const text = twin.locator('.fr-name__text')
		const fit = await text.evaluate(el => ({ w: el.scrollWidth - el.clientWidth, h: el.scrollHeight - el.clientHeight, ellipsis: getComputedStyle(el).whiteSpace }))
		expect(fit.w, 'no text cut sideways').toBeLessThanOrEqual(1)
		expect(fit.h, 'no text cut below').toBeLessThanOrEqual(1)
		expect(fit.ellipsis).toBe('normal')
		const row = await twin.boundingBox()
		const badge = await twin.locator('xpath=ancestor::div[contains(concat(" ", @class, " "), " fr-row ")][1]').locator('.fr-row__badge').boundingBox()
		if (test.info().project.name.startsWith('phone')) {
			// on a phone the badge has its own line under the name (E21)
			expect(badge.y, 'the wrapped name stays above the period badge').toBeGreaterThanOrEqual(row.y + row.height - 1)
		} else {
			expect(row.x + row.width, 'the wrapped name stays left of the period badge').toBeLessThanOrEqual(badge.x + 1)
		}
	}
	await annaA.scrollIntoViewIfNeeded()
	await shot(page, '0-tree')
	// personal roots sorted by display name: the twins side by side, A before B; no hex ID as visible text
	const names = (await tree.locator('button.fr-name .fr-name__text').allTextContents()).filter(n => n.startsWith('Personal · '))
	expect(names.indexOf(ANNA_B) - names.indexOf(ANNA_A)).toBe(1)
	expect(await tree.innerText()).not.toContain(OIDC_A)

	// details: name in the title, the ID as a selectable line
	await annaA.scrollIntoViewIfNeeded()
	await press(page, annaA)
	await expect(page.locator('#fr-detail-title')).toHaveText(ANNA_A)
	const idLine = page.locator('.fr-detail__account-id')
	await expect(idLine).toHaveText(`Account ID: ${OIDC_A}`)
	expect(await idLine.evaluate(el => getComputedStyle(el).userSelect)).toBe('text')
	const box = await idLine.boundingBox()
	const panel = await page.locator('.fr-detail').boundingBox()
	expect(box.x + box.width, 'the long ID wraps inside the panel').toBeLessThanOrEqual(panel.x + panel.width + 1)
	await idLine.scrollIntoViewIfNeeded()
	await shot(page, '1-details')

	// preview of the root: the dialog shows the path with the name, not the hex ID
	await press(page, page.getByRole('button', { name: 'Show affected files' }))
	const dialog = page.getByRole('dialog', { name: /Affected files/ })
	await expect(dialog).toBeVisible()
	const prevRow = dialog.locator('[data-file-id]:visible', { hasText: 'akte-hex.pdf' })
	await expect(prevRow).toContainText(`${ANNA_A}/Akten/akte-hex.pdf`)
	await expect(dialog).not.toContainText(OIDC_A)
	if (test.info().project.use.hasTouch) {
		await press(page, dialog.getByRole('button', { name: 'Close' }).first())
	} else {
		await page.keyboard.press('Escape')
	}
	await expect(dialog).toBeHidden()

	// log: the folder group and the message name Anna, the ID is the tooltip
	await selectTab(page, 'Log')
	const log = page.locator('#fr-tabpanel-log')
	await expect(log.locator('.fr-day').first()).toBeVisible()
	const search = log.getByRole('searchbox', { name: 'File contains' })
	await search.fill('geloescht-hex')
	await search.press('Enter')
	await openAllUntil(log, log.getByText('geloescht-hex.pdf').first())
	const group = log.locator('details.fr-folder', { has: page.getByText('geloescht-hex.pdf') }).first().locator('.fr-group__name')
	// two accounts are called Anna Müller: the log tells them apart like the tree (shortened ID)
	await expect(group).toHaveText(`${ANNA_A}/Akten`)
	await expect(group).toHaveAttribute('title', `Account ID: ${OIDC_A}`)
	const msg = log.locator('.fr-msg').filter({ hasText: 'via account' }).first()
	await expect(msg).toContainText('via account Anna Müller (a3f9e1b2…) (trash bin/activity name Anna Müller (a3f9e1b2…) as the deleting user')
	await expect(msg).not.toContainText(OIDC_A)
	await expect(msg.locator('.fr-account-name').first()).toHaveAttribute('title', `Account ID: ${OIDC_A}`)
	await msg.scrollIntoViewIfNeeded()
	await shot(page, '2-log')

	// CSV: account name and ID in their own columns
	const downloading = page.waitForEvent('download')
	await press(page, log.getByRole('button', { name: 'Export CSV' }))
	const csv = fs.readFileSync(await (await downloading).path(), 'utf8').replace(/^﻿/, '')
	const rows = csvRows(csv)
	const head = rows[0]
	const at = head.indexOf('Account name')
	expect(at, 'account columns right after Message').toBe(head.indexOf('Message') + 1)
	expect(head[at + 1]).toBe('Account ID')
	const row = rows.find(r => r.some(c => c.includes('geloescht-hex.pdf')))
	expect([row[at], row[at + 1]]).toEqual(['Anna Müller', OIDC_A])

	// Upcoming: the folder group of Anna's due file
	await selectTab(page, 'Upcoming')
	const upcoming = page.locator('#fr-tabpanel-upcoming')
	const upSearch = upcoming.getByRole('searchbox', { name: 'File contains' })
	await upSearch.fill('akte-hex')
	await upSearch.press('Enter')
	await upcoming.getByRole('combobox', { name: 'Time span' }).selectOption('0')
	await expect(upcoming.locator('p[role="status"]', { hasText: 'Loading' })).toHaveCount(0)
	await openAllUntil(upcoming, upcoming.getByText('akte-hex.pdf'))
	const upGroup = upcoming.locator('details.fr-folder', { has: page.getByText('akte-hex.pdf') }).locator('.fr-group__name')
	// Upcoming names the areas like the tree: the twin keeps its shortened ID
	await expect(upGroup).toHaveText(`${ANNA_A}/Akten`)
	await expect(upGroup).toHaveAttribute('title', `Account ID: ${OIDC_A}`)
	await upGroup.scrollIntoViewIfNeeded()
	await shot(page, '3-upcoming')
})

test('E14 a workspace account is named by its display name', async ({ page, project }) => {
	// the toggle changes the shared tree: one project only
	test.skip(project !== 'laptop-light', 'one project toggles the shared account')
	await openAdmin(page)
	await press(page, page.getByRole('button', { name: 'Expand all' }))
	const personal = page.locator('.fr-tree__list button.fr-name', { hasText: 'Personal · Projektarchiv' })
	await press(page, personal)
	const toggle = page.getByText('Workspace account', { exact: true })
	try {
		await forcePasswordPrompt(page)
		await press(page, toggle)
		await confirmPassword(page)
		await expect(page.locator('.fr-tree__list button.fr-name', { hasText: /^Projektarchiv$/ })).toHaveCount(1)
		await press(page, page.locator('.fr-tree__list button.fr-name', { hasText: /^Projektarchiv$/ }))
		await expect(page.locator('.fr-account')).toContainText('(account “Projektarchiv”)')
		await expect(page.locator('.fr-detail__account-id')).toHaveText(`Account ID: ${OIDC_C}`)
	} finally {
		await page.evaluate(async ([pass, uid]) => {
			const head = { requesttoken: window.OC.requestToken, 'Content-Type': 'application/json' }
			await fetch('/index.php/login/confirm', { method: 'POST', headers: head, body: JSON.stringify({ password: pass }) })
			await fetch(`/index.php/apps/folder_retention/api/accounts/${uid}/workspace`, { method: 'PUT', headers: head, body: JSON.stringify({ workspace: false }) })
		}, [ADMIN_PASS, OIDC_C])
	}
})

/*
 * Reaching controls the way a person scrolls (factory rule of 2026-12-17): mouse wheel on the laptop,
 * a finger swipe on touch, never scrollIntoView or a click that scrolls its target into view first.
 */

/** Is `locator` fully inside the window and on top at its centre (no sticky bar covers it)? */
async function expectReachable(locator) {
	await expect(locator).toBeInViewport({ ratio: 1 })
	const onTop = await locator.evaluate((el) => {
		const r = el.getBoundingClientRect()
		const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
		return !!hit && (el === hit || el.contains(hit))
	})
	expect(onTop, 'nothing covers it').toBe(true)
}

/** One scroll step as a person does it at (x, y): the wheel, or a finger swiping up by `dy` (CDP touch). */
async function scrollStep(page, x, y, dy) {
	if (!test.info().project.use.hasTouch) {
		await page.mouse.move(x, y)
		await page.mouse.wheel(0, dy)
		await page.waitForTimeout(150)
		return
	}
	const cdp = await page.context().newCDPSession(page)
	const steps = 8
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
	for (let i = 1; i <= steps; i++) {
		await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - (dy * i) / steps }] })
	}
	// the finger rests before it lifts: no fling past the target
	await page.waitForTimeout(250)
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - dy }] })
	await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
	await cdp.detach()
	await page.waitForTimeout(400)
}

/**
 * Scroll over `area` until `done()` holds; fails after 40 steps. `done` may answer -1 when the
 * target already lies above the window (scroll back), true when reached.
 */
async function scrollUntil(page, area, done, dy = 250) {
	for (let i = 0; i < 40; i++) {
		const state = await done()
		if (state === true) {
			return
		}
		const back = state === -1 ? -1 : 1
		const box = await area.boundingBox()
		const vh = page.viewportSize().height
		const top = Math.max(box.y, 60)
		const bottom = Math.min(box.y + box.height, vh - 10)
		const swipe = Math.min(dy, Math.max(40, (bottom - top) * 0.6))
		await scrollStep(page, Math.round(box.x + box.width / 2), Math.round(back > 0 ? bottom - 10 : top + 10), back * swipe)
	}
	expect(await done(), 'reached by scrolling').toBe(true)
}

/** true when `locator` is fully inside the window, -1 when it lies above it */
const inWindow = locator => locator.evaluate((el) => {
	const r = el.getBoundingClientRect()
	if (r.top >= 0 && r.bottom <= window.innerHeight && r.height > 0) {
		return true
	}
	return r.top < 0 ? -1 : false
})

/** Activate a control that is already in view, without Playwright scrolling it there. */
async function hit(page, locator) {
	await expectReachable(locator)
	if (test.info().project.use.hasTouch) {
		await locator.tap()
	} else {
		await locator.click()
	}
}

/**
 * Scroll the pinned panel with small wheel or swipe steps until `target` lies half under the action bar,
 * then click (tap on touch) the middle of its visible part: the click must do its work (aria-pressed)
 * and the panel must not move (a scroll between mousedown and mouseup loses the click).
 */
async function clickHalfCovered(page, panel, target) {
	const touch = test.info().project.use.hasTouch
	// from the panel's top, with the wheel or a swipe back
	await scrollUntil(page, panel, () => panel.evaluate(el => el.scrollTop === 0 || -1))
	const state = () => target.evaluate((el) => {
		const bar = el.closest('.fr-detail').querySelector('.fr-actions').getBoundingClientRect().top
		const r = el.getBoundingClientRect()
		if (r.top > bar - 16) {
			return 'below'
		}
		if (r.bottom < bar + 4) {
			return 'above'
		}
		return { x: r.left + r.width / 2, y: (r.top + bar) / 2 }
	})
	const box = await panel.boundingBox()
	let s = await state()
	let step = touch ? 24 : 12
	for (let i = 0; i < 60 && typeof s === 'string'; i++) {
		const was = s
		await scrollStep(page, Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 3), (s === 'below' ? 1 : -1) * step)
		s = await state()
		if (typeof s === 'string' && s !== was) {
			// went past the spot: back with smaller steps
			step = Math.max(6, step / 2)
		}
	}
	expect(typeof s, 'the control lies half under the bar').toBe('object')
	const top = await panel.evaluate(el => el.scrollTop)
	await shot(page, 'E17-0-half-covered')
	if (touch) {
		await page.touchscreen.tap(s.x, s.y)
	} else {
		await page.mouse.click(s.x, s.y)
	}
	await expect(target).toHaveAttribute('aria-pressed', 'true')
	await page.waitForTimeout(300)
	expect(Math.abs(await panel.evaluate(el => el.scrollTop) - top), 'the panel did not move').toBeLessThanOrEqual(1)
	await shot(page, 'E17-0-clicked')
}

test('E17 the detail panel is reachable as a whole, also when it is taller than the window', async ({ page, project }) => {
	// laptop and tablet held sideways: the panel is pinned beside the tree; the phone has one column
	const beside = !test.info().project.name.startsWith('phone')
	if (beside) {
		// a low window: the panel with the notify option no longer fits beside the long tree, and the
		// "Period counts from" buttons start under the bar (the case of clickHalfCovered)
		await page.setViewportSize({ width: test.info().project.use.hasTouch ? 1280 : 1366, height: 500 })
	}
	const vh = page.viewportSize().height
	await page.goto(ADMIN_URL)
	const tree = page.locator('.fr-tree')
	await expect(page.locator('.fr-tree__list')).toBeVisible()
	await scrollUntil(page, page.locator('#app-content-vue'), () => inWindow(page.getByRole('button', { name: 'Expand all' })))
	await hit(page, page.getByRole('button', { name: 'Expand all' }))
	await expect.poll(() => page.locator('.fr-tree__list').evaluate(el => el.getBoundingClientRect().height), { message: 'the tree is longer than the window' }).toBeGreaterThan(vh)

	// the folder by scrolling the tree, then a click or tap on its name
	const name = page.locator(`button.fr-name[title$="/E2E-${project}/Rules"]`)
	// inside every scroll box too, not only the window: the last pixels of the window lie under the content's rounded edge
	await scrollUntil(page, tree, () => reachableState(name))
	await hit(page, name)
	await expect(page.locator('#fr-detail-title')).toHaveText('Rules')
	const detail = page.locator('.fr-detail')
	const save = detail.getByRole('button', { name: 'Save', exact: true })
	const notifyRow = detail.locator('.fr-notify .checkbox-radio-switch')
	const notify = detail.getByRole('checkbox', { name: 'Notify the people who worked on the files one day before deletion' })
	const twoWeeks = detail.getByRole('button', { name: '2 weeks', exact: true })
	await scrollUntil(page, beside ? tree : page.locator('#app-content-vue'), () => reachableState(twoWeeks))
	await hit(page, twoWeeks)
	await expect(notifyRow).toBeVisible()
	const before = await notify.isChecked()
	const basis0 = (await savedRule(page, project, 'Rules'))?.basis ?? 'created'

	if (beside) {
		// down to the end of the tree with the wheel: the pinned panel stays whole inside the window
		// near the end in big steps, then in small ones: a step past the end takes the pinned panel up with it
		const treeEnd = margin => page.locator('.fr-tree__list').evaluate((el, m) => el.getBoundingClientRect().bottom <= window.innerHeight + m, margin)
		await scrollUntil(page, tree, () => treeEnd(200))
		await scrollUntil(page, tree, () => treeEnd(0), 30)
		const box = await detail.boundingBox()
		expect(box.y).toBeGreaterThanOrEqual(0)
		expect(box.y + box.height).toBeLessThanOrEqual(vh)
		expect(await detail.evaluate(el => el.scrollHeight > el.clientHeight + 1), 'the panel scrolls inside').toBe(true)
		await expect(detail.locator('.fr-actions')).toHaveClass(/fr-actions--more/)
		await expectReachable(save)

		// a click or tap on the visible half of a control half under the bar works and moves nothing
		await clickHalfCovered(page, detail, detail.getByRole('button', { name: basis0 === 'modified' ? 'Upload to Nextcloud' : 'Last modification', exact: true }))

		// keyboard: Tab from "Last modification" to the notify switch shows it whole, above the bar
		await detail.getByRole('button', { name: 'Last modification' }).focus()
		await page.keyboard.press('Tab')
		await expect(notify).toBeFocused()
		await expect(async () => expectReachable(notifyRow)).toPass({ timeout: 3_000 })
		await detail.evaluate((el) => { el.scrollTop = 0 })

		// the wheel over the panel scrolls it to its end: the shadow goes
		await scrollUntil(page, detail, () => detail.evaluate(el => el.scrollTop + el.clientHeight >= el.scrollHeight - 1))
		await expect(detail.locator('.fr-actions')).not.toHaveClass(/fr-actions--more/)
	} else {
		// one column: swipe the page down until the bar with Save is in view
		await scrollUntil(page, page.locator('#app-content-vue'), () => reachableState(save))
	}

	try {
		// the switch makes a change for sure (an earlier case may have saved "2 weeks" already): Discard appears
		await hit(page, notifyRow.locator('.checkbox-content, label').first())
		await expect(notify).toBeChecked({ checked: !before })
		for (const control of [notifyRow, detail.getByRole('button', { name: 'Show affected files' }), detail.getByRole('button', { name: 'Discard' }), save]) {
			if (!beside) {
				// one column: the switch adds a sentence to the summary above, which moves the bar down; swipe on
				await scrollUntil(page, page.locator('#app-content-vue'), () => reachableState(control))
			}
			await expectReachable(control)
		}
		await shot(page, 'E17-1-reached')
		await forcePasswordPrompt(page)
		await hit(page, save)
		await confirmPassword(page)
		await expect(page.locator('.fr-unsaved')).toHaveCount(0)
		expect(await savedRule(page, project, 'Rules')).toMatchObject({ periodValue: 2, periodUnit: 'week', notify: !before })
	} finally {
		// back to no rule-level notify for the other tests
		const rule = await savedRule(page, project, 'Rules')
		if (rule) {
			await page.evaluate(async ({ pass, r, basis }) => {
				const head = { requesttoken: window.OC.requestToken, 'Content-Type': 'application/json' }
				await fetch('/index.php/login/confirm', { method: 'POST', headers: head, body: JSON.stringify({ password: pass }) })
				await fetch(`/index.php/apps/folder_retention/api/rules/${r.folderId}`, {
					method: 'PUT',
					headers: head,
					body: JSON.stringify({ periodUnit: r.periodUnit, periodValue: r.periodValue, scope: r.scope, basis, notify: false }),
				})
			}, { pass: ADMIN_PASS, r: rule, basis: basis0 })
		}
	}

	if (beside) {
		// a window with room: the panel is as high as its content, no inner scroll, no shadow
		await page.setViewportSize({ width: page.viewportSize().width, height: 1400 })
		await openAdmin(page)
		await selectFolder(page, project, 'Rules')
		await expect(async () => {
			expect(await detail.evaluate(el => el.scrollHeight <= el.clientHeight + 1)).toBe(true)
		}).toPass({ timeout: 5_000 })
		await expect(detail.locator('.fr-actions')).not.toHaveClass(/fr-actions--more/)
	}
})

/**
 * true when `locator` is fully inside the window and inside every scroll box around it, and on top
 * at its centre; -1 when it lies above (or under the header at the top: scroll back), else false. No
 * tolerance: expectReachable() asks toBeInViewport({ ratio: 1 }), so a row 0.5 px past the edge (a swipe
 * stops on fractional pixels; on a phone with DPR 3 it reads as cut off) counts as not reached yet.
 */
const reachableState = locator => locator.evaluate((el) => {
	const r = el.getBoundingClientRect()
	let top = 0
	let bottom = window.innerHeight
	for (let p = el.parentElement; p; p = p.parentElement) {
		const oy = getComputedStyle(p).overflowY
		if (oy !== 'visible' && oy !== 'clip' && p !== document.documentElement && p !== document.body) {
			const b = p.getBoundingClientRect()
			top = Math.max(top, b.top)
			bottom = Math.min(bottom, b.bottom)
		}
	}
	if (r.height === 0) {
		return false
	}
	if (r.top < top) {
		return -1
	}
	if (r.bottom > bottom) {
		return false
	}
	const y = r.top + r.height / 2
	const hit = document.elementFromPoint(r.left + r.width / 2, y)
	if (hit && (el === hit || el.contains(hit))) {
		return true
	}
	// covered: by the header at the top (scroll back) or by a bar at the bottom (scroll on)
	return y < window.innerHeight / 2 ? -1 : false
})

test('E18 every control of the detail panel is reachable by wheel and swipe', async ({ page, project }) => {
	const laptop = test.info().project.name.startsWith('laptop')
	// the project's own window: no size is set here
	const vh = page.viewportSize().height
	const content = page.locator('#app-content-vue')
	const tree = page.locator('.fr-tree')
	await page.goto(ADMIN_URL)
	await expect(page.locator('.fr-tree__list')).toBeVisible()
	const expandAll = page.getByRole('button', { name: 'Expand all' })
	await scrollUntil(page, content, () => reachableState(expandAll))
	await hit(page, expandAll)
	await expect.poll(() => page.locator('.fr-tree__list').evaluate(el => el.getBoundingClientRect().height), { message: 'the tree is longer than the window' }).toBeGreaterThan(vh)

	// E2E-<project>: subfolders, three of them with their own rule
	const name = page.locator(`button.fr-name[title$="/E2E-${project}"]`)
	await expect(name).toHaveCount(1)
	await scrollUntil(page, tree, () => reachableState(name))
	await hit(page, name)
	await expect(page.locator('#fr-detail-title')).toHaveText(`E2E-${project}`)
	// laptop: the wheel over the pinned panel scrolls the panel, never the tree away from the chosen folder
	const rowY = async () => (await name.boundingBox()).y
	const startY = await rowY()
	const detail = page.locator('.fr-detail')
	const twoWeeks = detail.getByRole('button', { name: '2 weeks', exact: true })
	await scrollUntil(page, laptop ? detail : content, () => reachableState(twoWeeks))
	await hit(page, twoWeeks)
	// every group of the panel is there now
	await expect(detail.locator('div[role="group"][aria-label="Applies to"]')).toBeVisible()
	// Due, Soon, Long; Rules too once E01 or E17 saved its rule
	await expect.poll(() => detail.locator('.fr-overrides li').count()).toBeGreaterThanOrEqual(3)
	await expect(detail.locator('div[role="group"][aria-label="Period counts from"]')).toBeVisible()
	await expect(detail.locator('.fr-notify .checkbox-radio-switch')).toBeVisible()
	const save = detail.getByRole('button', { name: 'Save', exact: true })
	const discard = detail.getByRole('button', { name: 'Discard' })
	await expect(discard).toHaveCount(1)

	// every control in DOM order; a switch counts by its visible row (its input is hidden)
	const controls = detail.locator('button:visible, input:not([type="checkbox"]):not([type="radio"]):visible, select:visible, .checkbox-radio-switch:visible')
	const count = await controls.count()
	expect(count, 'controls of the panel').toBeGreaterThanOrEqual(15)
	expect(await controls.nth(count - 1).textContent(), 'Save comes last').toMatch(/^\s*Save\s*$/)
	const area = laptop ? detail : content
	const walk = async (from) => {
		for (let i = 0; i < count; i++) {
			const control = controls.nth(i)
			await scrollUntil(page, area, () => reachableState(control))
			await expectReachable(control)
			if (laptop) {
				expect(Math.abs(await rowY() - from), 'the chosen folder stays where it was while the panel scrolls').toBeLessThanOrEqual(1)
			}
		}
		await expect(save).toBeEnabled()
	}
	await walk(startY)
	await shot(page, 'E18-1-save-reached')
	if (laptop) {
		// the state the user reported: the tree scrolled to its end with the wheel, the panel pinned beside it
		await scrollUntil(page, tree, () => page.locator('.fr-tree__list').evaluate(el => el.getBoundingClientRect().bottom <= window.innerHeight))
		await walk(await rowY())
	}

	await scrollUntil(page, area, () => reachableState(discard))
	await hit(page, discard)
	await expect(page.locator('.fr-unsaved')).toHaveCount(0)
	const left = await page.evaluate(async (suffix) => {
		const head = { requesttoken: window.OC.requestToken }
		const rules = await (await fetch('/index.php/apps/folder_retention/api/rules', { headers: head })).json()
		return rules.find(r => r.path && r.path.endsWith(suffix)) ?? null
	}, `/E2E-${project}`)
	expect(left, 'no rule left on E2E-<project>').toBeNull()
})

/** Boxes of one tree row: name button, its text, the period chip, the source and the panel and tree. */
const rowBoxes = name => name.evaluate((btn) => {
	const box = el => {
		if (!el) {
			return null
		}
		const r = el.getBoundingClientRect()
		return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }
	}
	const row = btn.closest('.fr-row')
	const text = btn.querySelector('.fr-name__text')
	const src = row.querySelector('.fr-row__source')
	return {
		name: box(btn),
		textFits: text.scrollWidth <= text.clientWidth,
		badge: box(row.querySelector('.fr-badge')),
		source: getComputedStyle(src).display === 'none' ? null : box(src),
		sourceText: src.textContent.trim(),
		textLeft: text.getBoundingClientRect().left,
		sourceLeft: src.getBoundingClientRect().left + parseFloat(getComputedStyle(src).paddingInlineStart),
		sourceTitle: src.getAttribute('title'),
		sourceFits: src.scrollWidth <= src.clientWidth,
		tree: box(document.querySelector('.fr-tree')),
		panel: box(document.querySelector('.fr-layout__detail')),
		periodHead: box(document.querySelectorAll('.fr-tree__cols span')[1]),
	}
})

const apart = (a, b) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top

test('E19 folder names stay readable and tappable beside the detail panel, at every width from 1101 px', async ({ page, project }) => {
	const device = test.info().project.name.split('-')[0]
	test.skip(device === 'phone', 'the panel stands beside the tree only on wide windows')
	await openAdmin(page)
	await press(page, page.getByRole('button', { name: 'Expand all' }))
	const top = page.locator(`button.fr-name[title$="/E2E-${project}"]`)
	const due = page.locator(`button.fr-name[title$="/E2E-${project}/Due"]`)
	await expect(top).toHaveCount(1)
	await expect(due).toHaveCount(1)
	// laptop: every width; tablet (Galaxy Tab in landscape): its own window, by finger
	const widths = device === 'laptop' ? [1101, 1180, 1280, 1366, 1440, 1920] : [1280]
	for (const width of widths) {
		await page.setViewportSize({ width, height: 800 })
		await page.waitForTimeout(150)
		for (const [label, name] of [[`E2E-${project}`, top], ['Due', due]]) {
			const b = await rowBoxes(name)
			const at = `${label} at ${width} px`
			expect(b.name.width, `${at}: name button width`).toBeGreaterThanOrEqual(160)
			expect(b.textFits, `${at}: the whole name is shown`).toBe(true)
			expect(apart(b.name, b.badge), `${at}: name and period chip apart`).toBe(true)
			expect(b.source, `${at}: the source is shown`).not.toBeNull()
			expect(b.source.width, `${at}: source width`).toBeGreaterThanOrEqual(80)
			expect(apart(b.source, b.badge), `${at}: source and period chip apart`).toBe(true)
			expect(apart(b.source, b.name), `${at}: source and name apart`).toBe(true)
			expect(b.sourceFits || b.sourceTitle === b.sourceText, `${at}: the whole source is there`).toBe(true)
			if (b.source.top >= b.name.bottom - 1) {
				// the source as a second line: it starts where the name's text starts
				expect(Math.abs(b.sourceLeft - b.textLeft), `${at}: source under the name's text`).toBeLessThanOrEqual(2)
			}
			const beside = b.panel.left > b.tree.right
			// the panel stands under the tree only while the page is too narrow to give the names room
			// beside it (1101–1196 px with the navigation open); from 1280 px on it always stands beside
			expect(beside || width < 1280, `${at}: panel beside the tree`).toBe(true)
			if (beside) {
				expect(b.panel.width, `${at}: panel width`).toBeGreaterThanOrEqual(320)
				expect(b.panel.width, `${at}: panel width`).toBeLessThanOrEqual(420.5)
			} else {
				expect(b.panel.top, `${at}: panel under the tree`).toBeGreaterThanOrEqual(b.tree.bottom)
			}
			expect(Math.abs(b.periodHead.left - b.badge.left), `${at}: Period head over the chips (head ${b.periodHead.left}, chip ${b.badge.left})`).toBeLessThanOrEqual(2)
		}
		await shot(page, `E19-${width}`)
	}
	if (device === 'tablet') {
		// a Galaxy Tab reports a coarse pointer; Playwright's touch emulation alone keeps it fine (set after
		// the size changes, which reset the emulated media)
		const cdp = await page.context().newCDPSession(page)
		await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'pointer', value: 'coarse' }, { name: 'any-pointer', value: 'coarse' }] })
		expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), 'coarse pointer').toBe(true)
		// on touch the name is the app's touch target (--so-target, 44 px); measured while the emulation holds
		// (the touch swipes below open CDP sessions of their own, after which Chromium drops it)
		expect((await rowBoxes(due)).name.height, 'name button height on touch').toBeGreaterThanOrEqual(44)
		await shot(page, 'E19-touch')
	}
	// a finger (or the mouse) on the middle of the name selects the folder, not the chip beside it
	const content = page.locator('#app-content-vue')
	await scrollUntil(page, content, () => reachableState(due))
	const b = await rowBoxes(due)
	expect(b.name.height, 'name button height').toBeGreaterThanOrEqual(32)
	await hit(page, due)
	await expect(page.locator('#fr-detail-title')).toHaveText('Due')
	// the source line under the name chooses its folder too (a tap there is no dead spot)
	const topSource = top.locator('xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " fr-row ")][1]').locator('.fr-row__source')
	await scrollUntil(page, content, () => reachableState(topSource))
	await hit(page, topSource)
	await expect(page.locator('#fr-detail-title')).toHaveText(`E2E-${project}`)
})

const ARCHIVE = year => `Archiv Kundenkorrespondenz Jahrgang ${year}`
const LONGEST = 'Projektunterlagen der Abteilung Öffentlichkeitsarbeit für die Neugestaltung des Kundenportals mit Entwürfen, Freigaben und Übergabe'

/** Lines of a tree name, whether it shows all of it, and where its first line, chevron, icon and chip sit. */
const nameLines = name => name.evaluate((btn) => {
	const text = btn.querySelector('.fr-name__text')
	const row = btn.closest('.fr-row')
	const lh = parseFloat(getComputedStyle(text).lineHeight)
	const tr = text.getBoundingClientRect()
	const mid = (el) => {
		const r = el.getBoundingClientRect()
		return r.top + r.height / 2
	}
	const chevron = row.querySelector('.fr-chevron svg path')
	return {
		lines: Math.round(text.clientHeight / lh),
		whole: text.scrollHeight <= text.clientHeight + 1 && text.scrollWidth <= text.clientWidth,
		firstLine: tr.top + lh / 2,
		secondLine: { x: tr.left + Math.min(tr.width, 60) / 2, y: tr.top + lh * 1.5 },
		// the glyphs, not their boxes: a glyph off its box's middle is what a person sees
		chevron: chevron ? mid(chevron) : null,
		icon: mid(row.querySelector('.fr-icon svg path')),
		chip: mid(row.querySelector('.fr-badge')),
	}
})

test('E20 long folder names wrap before they are cut, the Period column is as wide as its chips', async ({ page, project }) => {
	const device = test.info().project.name.split('-')[0]
	test.skip(device === 'phone', 'checked where the tree stands beside or above the panel on wide windows')
	await openAdmin(page)
	await press(page, page.getByRole('button', { name: 'Expand all' }))
	const named = label => page.locator(`button.fr-name[title$="/E2E-${project}/${label}"]`)
	const y23 = named(ARCHIVE(2023))
	const y24 = named(ARCHIVE(2024))
	const longest = named(LONGEST)
	// E2E-<project>: a row with a chevron, one line
	const parent = page.locator(`button.fr-name[title$="/E2E-${project}"]`)
	await expect(y24).toHaveCount(1)
	// ends at 1280 px, the width of the report, for the steps below
	const widths = device === 'laptop' ? [1100, 1366, 1920, 1280] : [1280]
	for (const width of widths) {
		await page.setViewportSize({ width, height: 800 })
		await page.waitForTimeout(150)
		// the year, the one thing that tells the folders apart, is there: the whole name, in more lines where needed
		for (const [what, name] of [['2023', y23], ['2024', y24], ['parent', parent]]) {
			const at = `${what} at ${width} px`
			const l = await nameLines(name)
			expect(l.whole, `${at}: the whole name is shown`).toBe(true)
			if (what === 'parent') {
				expect(l.chevron, `${at}: chevron`).not.toBeNull()
			} else {
				await expect(name.locator('.fr-name__text')).toHaveText(new RegExp(`${what}$`))
			}
			const b = await rowBoxes(name)
			expect(apart(b.name, b.badge), `${at}: name and chip apart`).toBe(true)
			if (b.source) {
				expect(apart(b.source, b.badge) && apart(b.source, b.name), `${at}: source apart`).toBe(true)
			}
			// chevron (where there is one) and icon sit exactly on the middle of the name's first line, the chip near it
			for (const [part, y, off] of [['icon', l.icon, 1], ['chip', l.chip, 4], ['chevron', l.chevron, 1]]) {
				if (y !== null) {
					expect(Math.abs(y - l.firstLine), `${at}: ${part} on the first line`).toBeLessThanOrEqual(off)
				}
			}
		}
		// the 131-character name: at most three lines, then "…"; its whole path is in the title
		const l = await nameLines(longest)
		expect(l.lines, `longest name at ${width} px: lines`).toBeLessThanOrEqual(3)
		await expect(longest).toHaveAttribute('title', new RegExp(`/${LONGEST}$`))
		// the Period column is as wide as its widest chip, the head over the chips, no chip wrapped or cut
		const col = await page.evaluate(() => {
			const chips = [...document.querySelectorAll('.fr-tree__list .fr-badge')].filter(c => c.getClientRects().length)
			const cellEl = document.querySelector('.fr-tree__list .fr-row__badge')
			// a chip fills the column, so its own box says nothing: measure a copy at its natural width
			const natural = (c) => {
				const copy = c.cloneNode(true)
				copy.style.cssText = 'position:absolute;visibility:hidden;width:max-content'
				cellEl.appendChild(copy)
				const w = copy.getBoundingClientRect().width
				copy.remove()
				return w
			}
			const em = parseFloat(getComputedStyle(cellEl).fontSize)
			return {
				cell: cellEl.getBoundingClientRect().width,
				old: 9 * em,
				widest: Math.max(...chips.map(natural)),
				// every label the column can show (the unseen chips of App.vue: No deletion, Never delete, 3650 days/weeks/months)
				possible: Math.max(...[...document.querySelectorAll('.fr-tree__sizer .fr-badge')].map(natural)),
				wrapped: chips.filter(c => c.getBoundingClientRect().height > 24).length,
				cut: chips.filter(c => c.scrollWidth > c.clientWidth + 1).length,
				head: document.querySelectorAll('.fr-tree__cols span')[1].getBoundingClientRect().left,
				chip: chips[0].getBoundingClientRect().left,
			}
		})
		// as wide as the widest chip there can be (so a new period never moves the column), and no wider
		expect(col.cell, `Period column at ${width} px (widest possible chip ${col.possible})`).toBeLessThanOrEqual(col.possible + 4)
		expect(col.cell, `Period column at ${width} px holds the widest chip ${col.widest}`).toBeGreaterThanOrEqual(col.widest)
		expect(col.cell, `Period column at ${width} px narrower than the old 9em (${col.old})`).toBeLessThan(col.old)
		expect(col.wrapped, `wrapped chips at ${width} px`).toBe(0)
		expect(col.cut, `cut chips at ${width} px`).toBe(0)
		expect(Math.abs(col.head - col.chip), `Period head over the chips at ${width} px`).toBeLessThanOrEqual(2)
		await shot(page, `E20-${width}`)
	}
	// a finger (or the mouse) on the name's second line chooses that folder; the panel head names it whole
	const content = page.locator('#app-content-vue')
	await scrollUntil(page, content, () => reachableState(y24))
	await expectReachable(y24)
	await shot(page, 'E20-archive')
	const l = await nameLines(y24)
	const at = l.lines > 1 ? l.secondLine : { x: l.secondLine.x, y: l.firstLine }
	const onName = await y24.evaluate((btn, p) => {
		const h = document.elementFromPoint(p.x, p.y)
		return !!h && btn.contains(h)
	}, at)
	expect(onName, 'the point on the name is the name').toBe(true)
	if (test.info().project.use.hasTouch) {
		await page.touchscreen.tap(at.x, at.y)
	} else {
		await page.mouse.click(at.x, at.y)
	}
	await expect(page.locator('#fr-detail-title')).toHaveText(ARCHIVE(2024))
	await scrollUntil(page, content, () => reachableState(longest))
	await hit(page, longest)
	await expect(page.locator('#fr-detail-title')).toHaveText(LONGEST)
	await shot(page, 'E20-chosen')
})

const SNAKE = 'Steuerunterlagen_Belege_Quartalsabschluss_2025'
const GIANT = 'Donaudampfschifffahrtsgesellschaftskapitänsmützensammlung'

/**
 * Where a tree name wraps: for each line break the character before it and the one after it
 * (measured per character with a Range), the room the name has, and its left edge (the icon's).
 */
const nameBreaks = name => name.evaluate((btn) => {
	const text = btn.querySelector('.fr-name__text')
	const chars = []
	const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT)
	for (let n = walker.nextNode(); n; n = walker.nextNode()) {
		for (let i = 0; i < n.data.length; i++) {
			const r = document.createRange()
			r.setStart(n, i)
			r.setEnd(n, i + 1)
			const rect = r.getClientRects()[0]
			chars.push({ c: n.data[i], top: rect ? rect.top : null })
		}
	}
	const lh = parseFloat(getComputedStyle(text).lineHeight)
	const breaks = []
	let lineTop = chars[0].top
	for (let i = 1; i < chars.length; i++) {
		if (chars[i].top !== null && chars[i].top > lineTop + lh / 2) {
			breaks.push({ before: chars[i - 1].c, after: chars[i].c })
			lineTop = chars[i].top
		}
	}
	const cs = getComputedStyle(btn)
	const row = btn.closest('.fr-row')
	return {
		breaks,
		room: btn.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight),
		icon: row.querySelector('.fr-icon').getBoundingClientRect().left,
	}
})

/** a break between words: after a space, a hyphen or an underscore (or before a space the browser hides) */
const betweenWords = b => [' ', '-', '_'].includes(b.before) || b.after === ' '

test('E21 folder names on a phone get room and wrap between words, the chip stands under the name', async ({ page, project }) => {
	const device = test.info().project.name.split('-')[0]
	test.skip(device === 'tablet' || project === 'laptop-dark', 'phone in both themes; the laptop once that nothing moved')
	await openAdmin(page)
	await press(page, page.getByRole('button', { name: 'Expand all' }))
	const named = label => page.locator(`button.fr-name[title$="/E2E-${project}/${label}"]`)
	const parent = page.locator(`button.fr-name[title$="/E2E-${project}"]`)
	const y24 = named(ARCHIVE(2024))
	const longest = named(LONGEST)
	const snake = named(SNAKE)
	const giant = named(GIANT)
	await expect(snake).toHaveCount(1)
	await expect(giant).toHaveCount(1)
	const content = page.locator('#app-content-vue')
	const p3 = await nameBreaks(parent)
	const p4 = await nameBreaks(y24)
	if (device === 'laptop') {
		// nothing moved: chip beside the name, 20px per level, a snake_case name breaks only between its words
		expect(Math.abs(p4.icon - p3.icon - 20), 'indent per level on the laptop').toBeLessThanOrEqual(1)
		for (const name of [parent, y24, snake]) {
			const b = await rowBoxes(name)
			expect(b.badge.left, 'chip right of the name').toBeGreaterThanOrEqual(b.name.right - 1)
		}
		const s = await nameBreaks(snake)
		expect(s.breaks.every(betweenWords), `snake_case breaks ${JSON.stringify(s.breaks)}`).toBe(true)
		return
	}
	expect(Math.abs(p4.icon - p3.icon - 12), 'indent per level on a phone').toBeLessThanOrEqual(1)
	// every name, on level 3 and 4, has some 230px; it wraps only between words, a word longer than the line is split
	for (const [what, name] of [['level 3', parent], ['archive', y24], ['longest', longest], ['snake', snake], ['giant', giant]]) {
		const n = await nameBreaks(name)
		expect(n.room, `${what}: room of the name`).toBeGreaterThanOrEqual(180)
		if (what !== 'giant') {
			expect(n.breaks.every(betweenWords), `${what}: breaks ${JSON.stringify(n.breaks)}`).toBe(true)
		}
		const b = await rowBoxes(name)
		expect(b.badge.top, `${what}: chip under the name`).toBeGreaterThanOrEqual(b.name.bottom - 1)
		expect(apart(b.name, b.badge), `${what}: chip and name apart`).toBe(true)
	}
	const s = await nameBreaks(snake)
	expect(s.breaks.length, 'the snake_case name wraps on a phone').toBeGreaterThan(0)
	expect(s.breaks.some(b => b.before === '_'), `snake_case breaks after "_": ${JSON.stringify(s.breaks)}`).toBe(true)
	expect((await nameBreaks(giant)).breaks.length, 'the giant word is split').toBeGreaterThan(0)
	expect((await nameLines(longest)).lines, 'longest name: lines').toBeLessThanOrEqual(3)
	// the snake_case name keeps its text: the breaks add no character
	await expect(snake.locator('.fr-name__text')).toHaveText(SNAKE)
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'no sideways scroll').toBe(true)
	await shot(page, 'E21-tree')
	// each chip, reached by a finger swipe, is whole, on top, and a tap on it chooses its folder
	for (const [label, name] of [[ARCHIVE(2024), y24], [SNAKE, snake], [GIANT, giant]]) {
		const chip = name.locator('xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " fr-row ")][1]').locator('.fr-badge')
		await scrollUntil(page, content, () => reachableState(chip))
		await expect(chip).toBeInViewport({ ratio: 1 })
		const c = await chip.evaluate((el) => {
			const r = el.getBoundingClientRect()
			const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
			return { x: r.left + r.width / 2, y: r.top + r.height / 2, onTop: !!hit && el.contains(hit), cut: el.scrollWidth > el.clientWidth + 1 }
		})
		expect(c.onTop, `${label}: chip not covered`).toBe(true)
		expect(c.cut, `${label}: chip not cut`).toBe(false)
		await page.touchscreen.tap(c.x, c.y)
		await expect(page.locator('#fr-detail-title')).toHaveText(label)
	}
	await shot(page, 'E21-chosen')
})

test('E22 at the top of the page the pinned panel ends inside the window: Save by the wheel over the panel alone', async ({ page }) => {
	test.skip(!test.info().project.name.startsWith('laptop'), 'the panel stands pinned beside the tree on the laptop')
	const content = page.locator('#app-content-vue')
	const detail = page.locator('.fr-detail')
	const save = detail.getByRole('button', { name: 'Save', exact: true })
	const discard = detail.getByRole('button', { name: 'Discard' })
	const pageTop = () => content.evaluate(el => el.scrollTop)
	const panelBottom = async () => {
		const box = await detail.boundingBox()
		return box.y + box.height
	}
	for (const height of [768, 900]) {
		const width = height === 768 ? 1366 : 1440
		await page.setViewportSize({ width, height })
		await page.goto(ADMIN_URL)
		await expect(page.locator('.fr-tree__list')).toBeVisible()
		const expandAll = page.getByRole('button', { name: 'Expand all' })
		await hit(page, expandAll)
		await expect.poll(() => page.locator('.fr-tree__list').evaluate(el => el.getBoundingClientRect().height), { message: 'the tree is longer than the window' }).toBeGreaterThan(height)
		expect(await pageTop(), 'the page is at its top').toBe(0)

		// a folder in view at the top of the tree, chosen without any scrolling: Team-<project> or E2E-<project>
		const name = page.locator('button.fr-name:visible')
		let pick = null
		for (let i = 0; i < await name.count() && !pick; i++) {
			if (/(^|\/)(E2E|Team)-[a-z]+-[a-z]+$/.test(await name.nth(i).getAttribute('title')) && await inWindow(name.nth(i)) === true) {
				pick = name.nth(i)
			}
		}
		expect(pick, 'a test folder in the window at the top of the page').not.toBeNull()
		const label = (await pick.getAttribute('title')).split('/').pop()
		await hit(page, pick)
		await expect(page.locator('#fr-detail-title')).toHaveText(label)
		// a period that is not the folder's one yet (another project's E10 may change the Team default): a change for sure
		const preset = detail.locator('.fr-toggles--grid button[aria-pressed="false"]').filter({ hasText: /^\s*(1 week|2 weeks|1 month)\s*$/ }).first()
		await scrollUntil(page, detail, () => reachableState(preset))
		await hit(page, preset)
		await expect(discard).toHaveCount(1)
		await expect(detail.locator('div[role="group"][aria-label="Period counts from"]')).toBeVisible()
		expect(await pageTop(), 'still at the top of the page').toBe(0)

		// the panel starts low and ends inside the window, more content than room: it scrolls inside
		expect((await detail.boundingBox()).y, 'the panel starts below the page head').toBeGreaterThan(200)
		expect(await panelBottom(), 'the panel ends inside the window').toBeLessThanOrEqual(height)
		expect(await detail.evaluate(el => el.scrollHeight > el.clientHeight + 1), 'the panel scrolls inside').toBe(true)
		await shot(page, `E22-${height}-top`)

		// the wheel over the panel alone, down to its end; the page does not move
		await scrollUntil(page, detail, () => detail.evaluate(el => el.scrollTop + el.clientHeight >= el.scrollHeight - 1))
		expect(await pageTop(), 'the wheel over the panel leaves the page where it is').toBe(0)
		await expectReachable(discard)
		await expectReachable(save)
		await shot(page, `E22-${height}-save`)

		// the wheel over the tree scrolls the page: the panel grows towards where it sticks, its end stays in the window
		const before = (await detail.boundingBox()).height
		const tree = page.locator('.fr-tree')
		const box = await tree.boundingBox()
		await scrollStep(page, Math.round(box.x + box.width / 2), Math.round(height - 100), 150)
		expect(await pageTop(), 'the page scrolled').toBeGreaterThan(0)
		expect((await detail.boundingBox()).height, 'the panel grew with the page').toBeGreaterThan(before)
		expect(await panelBottom(), 'its end stays in the window').toBeLessThanOrEqual(height)
		await scrollUntil(page, detail, () => reachableState(save))
		await expectReachable(save)
		await shot(page, `E22-${height}-scrolled`)

		// nothing saved
		await scrollUntil(page, detail, () => reachableState(discard))
		await hit(page, discard)
		await expect(page.locator('.fr-unsaved')).toHaveCount(0)
	}
})

/*
 * E24: the head of the preview "Affected files" (acceptance run of 0.10.2: the dialog's one-line head took the full
 * folder name, which ran under the close button on a tablet and under "Time span" on a phone). The dialog is
 * called "Affected files"; the folder stands as a wrapping line at the top of its content.
 */
const LONG_FOLDER = 'Projektunterlagen der Abteilung Öffentlichkeitsarbeit für die Neugestaltung des Kundenportals mit Entwürfen, Freigaben und Übergabe'

/** Each text line of `locator` (a block of wrapped text): its centre is on top, nothing covers it. */
async function linesOnTop(locator) {
	return locator.evaluate((el) => {
		const range = document.createRange()
		range.selectNodeContents(el)
		const lines = [...range.getClientRects()].filter(r => r.width > 0 && r.height > 0)
		return lines.map((r) => {
			const hit = document.elementFromPoint(r.left + Math.min(r.width / 2, 20), r.top + r.height / 2)
			return !!hit && (el === hit || el.contains(hit))
		})
	})
}

/** The element of the open dialog that scrolls its content (marked data-e2e-scroll), as a locator. */
async function dialogScroller(page, dialog) {
	await dialog.locator('.fr-preview').evaluate((el) => {
		for (let e = el; e; e = e.parentElement) {
			const s = getComputedStyle(e)
			if (/(auto|scroll)/.test(s.overflowY)) {
				e.setAttribute('data-e2e-scroll', '1')
				return
			}
		}
		el.setAttribute('data-e2e-scroll', '1')
	})
	return page.locator('[data-e2e-scroll="1"]')
}

/** true when `locator` lies fully inside the visible part of `area` (and the window), -1 when it lies above it */
const inArea = (locator, area) => locator.evaluate((el, box) => {
	const r = el.getBoundingClientRect()
	const top = Math.max(box.top, 0)
	const bottom = Math.min(box.bottom, window.innerHeight)
	if (r.top >= top && r.bottom <= bottom + 0.5 && r.height > 0) {
		return true
	}
	return r.top < top ? -1 : false
}, area)

test('E24 the preview names the folder in a wrapping line, nothing covers its head', async ({ page, project }) => {
	await openAdmin(page)
	await selectFolder(page, project, LONG_FOLDER)
	await press(page, page.getByRole('button', { name: 'Show affected files' }))
	const dialog = page.getByRole('dialog', { name: /^Affected files$/ })
	await expect(dialog).toBeVisible()
	const title = dialog.getByRole('heading', { name: 'Affected files' })
	const folder = dialog.locator('.fr-preview__folder')
	const span = dialog.getByRole('combobox', { name: 'Time span' })
	const close = dialog.getByRole('button', { name: 'Close' }).first()
	await expect(folder).toHaveText(`Folder “${LONG_FOLDER}”`)

	// AK3: title, folder line and the time span field whole in the window and on top
	for (const el of [title, folder, span]) {
		await expectReachable(el)
	}
	expect(await linesOnTop(title), 'the title is not covered').not.toContain(false)
	const lines = await linesOnTop(folder)
	expect(lines, 'every line of the folder name is on top').not.toContain(false)
	// the text itself, not the heading's box (a block as wide as the head, the close button sits on its right)
	const textBox = l => l.evaluate((el) => {
		const range = document.createRange()
		range.selectNodeContents(el)
		const r = range.getBoundingClientRect()
		return { x: r.x, y: r.y, width: r.width, height: r.height }
	})
	const [t, f, s, c] = await Promise.all([textBox(title), textBox(folder), span.boundingBox(), close.boundingBox()])
	const cross = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
	expect(cross(c, t), 'the close button lies beside the title').toBe(false)
	expect(cross(c, f), 'the close button lies beside the folder line').toBe(false)
	expect(f.y + f.height, 'the folder line ends above the time span row').toBeLessThanOrEqual(s.y + 1)

	// AK2: it wraps instead of being cut; on a phone it needs more than one line
	const fit = await folder.evaluate(el => ({ sw: el.scrollWidth, cw: el.clientWidth, lh: parseFloat(getComputedStyle(el).lineHeight) || 20, h: el.getBoundingClientRect().height }))
	expect(fit.sw, 'no sideways overflow').toBeLessThanOrEqual(fit.cw + 1)
	if (project.startsWith('phone')) {
		expect(fit.h, 'the name wraps onto more lines').toBeGreaterThan(fit.lh * 1.5)
		expect(lines.length).toBeGreaterThan(1)
	}
	// O4: the line is readable in light and dark
	const colours = await folder.evaluate((el) => {
		let bg = 'rgba(0, 0, 0, 0)'
		for (let e = el; e && /rgba\(0, 0, 0, 0\)|transparent/.test(bg); e = e.parentElement) {
			bg = getComputedStyle(e).backgroundColor
		}
		return { fg: getComputedStyle(el).color, bg }
	})
	expect(contrast(colours.fg, colours.bg)).toBeGreaterThanOrEqual(4.5)
	await shot(page, 'E24-head')
	await hit(page, close)
	await expect(dialog).toBeHidden()

	// a long preview: the project folder over 90 days, scrolled to its end and back by wheel or swipe only
	const root = page.locator(`button.fr-name[title$="/E2E-${project}"]`)
	await expect(root).toHaveCount(1)
	await press(page, root)
	await expect(page.locator('#fr-detail-title')).toHaveText(`E2E-${project}`)
	await press(page, page.getByRole('button', { name: 'Show affected files' }))
	await expect(dialog).toBeVisible()
	await dialog.getByRole('combobox', { name: 'Time span' }).selectOption('90')
	const rows = dialog.locator('[data-file-id]:visible')
	await expect(rows.first()).toBeVisible()
	const area = await dialogScroller(page, dialog)
	if (project.startsWith('phone')) {
		const len = await area.evaluate(el => ({ sh: el.scrollHeight, ch: el.clientHeight }))
		expect(len.sh, 'on a phone the preview is longer than its window').toBeGreaterThan(len.ch)
	}
	const box = await area.evaluate((el) => {
		const r = el.getBoundingClientRect()
		return { top: r.top, bottom: r.bottom }
	})
	const last = rows.last()
	await scrollUntil(page, area, () => inArea(last, box))
	await expectReachable(last.locator('td, .fr-card__path').first())
	await shot(page, 'E24-end')
	// back up: the head (outside the scrolling content) stays, the folder line comes back whole
	await scrollUntil(page, area, async () => (await inArea(folder, box)) === true || -1)
	await expectReachable(title)
	await expectReachable(folder)
	await hit(page, close)
	await expect(dialog).toBeHidden()

	// the default rules are no folder: their preview names the rule as the details do, without "Folder"
	for (const [row, name] of [
		['button.fr-name[title="Default rule · all other files"]', 'Default rule'],
		['button.fr-name[title^="Personal folders ("]', 'Default rule · personal folders'],
	]) {
		await press(page, page.locator(row).first())
		await expect(page.locator('#fr-detail-title')).toHaveText(name)
		await press(page, page.getByRole('button', { name: 'Show affected files' }))
		await expect(dialog).toBeVisible()
		await expect(folder).toHaveText(name)
		await expectReachable(folder)
		await hit(page, close)
		await expect(dialog).toBeHidden()
	}
})

test('E23 the tabs of Deletions lie whole in their bar and are reached by wheel and swipe', async ({ page }) => {
	const vh = page.viewportSize().height
	const content = page.locator('#app-content-vue')
	const bar = page.locator('.fr-log [role="tablist"]')
	const upcoming = bar.getByRole('tab', { name: 'Upcoming' })
	const log = bar.getByRole('tab', { name: 'Log' })
	await page.goto(ADMIN_URL)
	await expect(page.locator('.fr-tree__list')).toBeVisible()
	// the whole tree open: the page is longer than the window
	const expandAll = page.getByRole('button', { name: 'Expand all' })
	await scrollUntil(page, content, () => reachableState(expandAll))
	await hit(page, expandAll)
	await expect.poll(() => page.locator('.fr-tree__list').evaluate(el => el.getBoundingClientRect().height), { message: 'the tree is longer than the window' }).toBeGreaterThan(vh)

	// down to the tab bar by wheel or swipe only
	await scrollUntil(page, content, async () => (await inWindow(upcoming)) === true && (await inWindow(log)) === true)
	for (const tab of [upcoming, log]) {
		await expectReachable(tab)
	}

	// each tab lies inside the bar (nothing clipped), the bar does not scroll upright
	const fit = await bar.evaluate((el) => {
		const b = el.getBoundingClientRect()
		return {
			scroll: el.scrollHeight - el.clientHeight,
			over: [...el.querySelectorAll('[role="tab"]')].map(t => t.getBoundingClientRect().bottom - b.bottom),
			baseline: getComputedStyle(el).boxShadow,
		}
	})
	expect(fit.scroll, 'the tab bar has no upright scroll').toBeLessThanOrEqual(0)
	expect(fit.over).toHaveLength(2)
	for (const over of fit.over) {
		expect(over, 'tab bottom inside the bar').toBeLessThanOrEqual(0.5)
	}
	// look unchanged: a 1px baseline over the whole bar, the active tab underlined 2px
	expect(fit.baseline, 'baseline as an inset 1px line').toMatch(/inset/)
	expect(fit.baseline).toMatch(/0px -1px 0px/)
	await shot(page, 'E23-tabs')

	for (const tab of [log, upcoming]) {
		await hit(page, tab)
		await expect(tab).toHaveAttribute('aria-selected', 'true')
		expect(await tab.evaluate(el => getComputedStyle(el).borderBottomWidth), 'active tab underline').toBe('2px')
		await expectReachable(tab)
	}
	await shot(page, 'E23-upcoming-active')
})

test('E25 the preview of affected files: cards on the phone, nothing sideways, its end and Close reached by wheel and swipe', async ({ page }) => {
	const phone = test.info().project.name.startsWith('phone')
	await openAdmin(page)
	// the way to the preview is not what this case checks (E22, E24 do): reach the folder as selectFolder does,
	// the long tree of all projects made swiping to it on the tablet flaky in the full run.
	// alice's personal root holds the files of every project: with "Next 90 days" the list is longer than the window
	await press(page, page.getByRole('button', { name: 'Expand all' }))
	const root = page.locator('.fr-tree__list button.fr-name', { hasText: /^Personal · Alice$/ })
	await expect(root).toHaveCount(1)
	await press(page, root)
	await expect(page.locator('#fr-detail-title')).toHaveText('Personal · Alice')
	await press(page, page.getByRole('button', { name: 'Show affected files' }))
	const dialog = page.getByRole('dialog', { name: /Affected files/ })
	await expect(dialog).toBeVisible()
	const span = dialog.getByRole('combobox', { name: 'Time span' })
	await expectReachable(span)
	await span.selectOption('90')
	const items = dialog.locator('[data-file-id]:visible')
	await expect.poll(() => items.count(), { message: 'files of every project listed' }).toBeGreaterThanOrEqual(20)
	const area = dialog.locator('.dialog__content')
	expect(await area.evaluate(el => el.scrollHeight > el.clientHeight + 1), 'the list is longer than the dialog').toBe(true)

	const cards = dialog.locator('.fr-card')
	const table = dialog.locator('.fr-table')
	if (phone) {
		// one card per file, the table is gone; label and value of each fact inside the card
		await expect(table).toBeHidden()
		await expect(cards.first()).toBeVisible()
		expect(await cards.count()).toBe(await items.count())
		const first = cards.first()
		await expect(first.locator('dt')).toHaveText(['Rule', 'Reference date', 'Deletion from', 'Size'])
		const inside = await cards.evaluateAll(cs => cs.map((c) => {
			const box = c.getBoundingClientRect()
			const parts = [...c.querySelectorAll('.fr-card__path, dt, dd')].map(e => e.getBoundingClientRect().right)
			return { over: Math.max(...parts) - box.right, scroll: c.scrollWidth - c.clientWidth }
		}))
		for (const { over, scroll } of inside) {
			expect(over, 'every fact inside its card').toBeLessThanOrEqual(1)
			expect(scroll, 'the card does not scroll sideways').toBeLessThanOrEqual(1)
		}
		expect(await area.evaluate(el => el.scrollWidth - el.clientWidth), 'the dialog does not scroll sideways').toBeLessThanOrEqual(1)
		expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 'the page does not scroll sideways').toBeLessThanOrEqual(0)
		const long = cards.filter({ hasText: 'Social media plan for the spring launch.txt' }).first()
		await expect(long.locator('.fr-card__path')).toBeVisible()
	} else {
		// laptop and tablet keep the table with its five column heads
		await expect(cards.first()).toBeHidden()
		await expect(table.locator('th')).toHaveText(['File', 'Rule', 'Reference date', 'Deletion from', 'Size'])
	}
	await shot(page, 'E25-0-top')

	// down to the last file inside the dialog by wheel or swipe only
	const last = items.last()
	// to the very end of the dialog's own scroll area (the window test alone does not see its clipping);
	// long steps: the list of every project is several windows long
	const atEnd = () => area.evaluate(el => el.scrollTop + el.clientHeight >= el.scrollHeight - 1)
	await scrollUntil(page, area, async () => (await atEnd()) && (await reachableState(last)) === true, 450)
	await expectReachable(last)
	await shot(page, 'E25-1-end')

	// back up to the top of the list: the time span and Close in view and on top, then close with a tap or click
	const close = dialog.getByRole('button', { name: 'Close' }).first()
	await scrollUntil(page, area, () => area.evaluate(el => el.scrollTop <= 0 || -1), 450)
	await expectReachable(span)
	await expectReachable(close)
	await hit(page, close)
	await expect(dialog).toBeHidden()
})

test('E28 the preview switches to cards by the dialog\'s width: no sideways scroll at any window width', async ({ page, project }) => {
	test.skip(!test.info().project.name.startsWith('laptop'), 'window widths between phone and laptop, with the mouse')
	await openAdmin(page)
	await selectFolder(page, project, 'Long')
	await press(page, page.getByRole('button', { name: 'Show affected files' }))
	const dialog = page.getByRole('dialog', { name: /Affected files/ })
	await expect(dialog).toBeVisible()
	await dialog.getByRole('combobox', { name: 'Time span' }).selectOption('90')
	await expect(dialog.locator('[data-file-id]:visible', { hasText: 'Social media plan for the spring launch.txt' })).toHaveCount(1)
	for (const width of [705, 720, 740, 800, 1366]) {
		await page.setViewportSize({ width, height: 768 })
		// either form shows every file whole: the table only where it fits the dialog, else the cards
		await expect.poll(() => dialog.locator('.fr-table-wrap, .fr-cards').evaluateAll(els => els
			.filter(el => getComputedStyle(el).display !== 'none')
			.map(el => el.scrollWidth - el.clientWidth)), { message: `one form visible at ${width} px, no sideways scroll` }).toEqual([expect.any(Number)])
		const over = await dialog.locator('.fr-table-wrap, .fr-cards').evaluateAll(els => els
			.filter(el => getComputedStyle(el).display !== 'none')
			.map(el => el.scrollWidth - el.clientWidth)[0])
		expect(over, `nothing scrolls sideways at ${width} px`).toBeLessThanOrEqual(1)
		expect(await dialog.locator('.dialog__content').evaluate(el => el.scrollWidth - el.clientWidth), `dialog at ${width} px`).toBeLessThanOrEqual(1)
		await shot(page, `E28-${width}`)
	}
	// the reported width: cards; the laptop: the table
	await page.setViewportSize({ width: 720, height: 768 })
	await expect(dialog.locator('.fr-cards')).toBeVisible()
	await expect(dialog.locator('.fr-table-wrap')).toBeHidden()
	await page.setViewportSize({ width: 1366, height: 768 })
	await expect(dialog.locator('.fr-table-wrap')).toBeVisible()
	await expect(dialog.locator('.fr-cards')).toBeHidden()
	// Close in view at the top of the dialog (Esc after the select has its own backlog line)
	await dialog.getByRole('button', { name: 'Close' }).first().click()
	await expect(dialog).toBeHidden()
})

/**
 * Middles of a tree row's parts, measured on what a person sees: the chevron's and the folder icon's
 * drawn glyph (the <path>, not the svg box), the chevron button, the loading spinner and the name's first line.
 */
const chevronParts = part => part.evaluate((el) => {
	const row = el.closest('.fr-row')
	const mid = (el) => {
		if (!el) {
			return null
		}
		const r = el.getBoundingClientRect()
		return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
	}
	const text = row.querySelector('.fr-name__text')
	return {
		button: mid(row.querySelector('button.fr-chevron')),
		glyph: mid(row.querySelector('button.fr-chevron .icon-vue svg path')),
		spinner: mid(row.querySelector('button.fr-chevron .loading-icon svg')),
		icon: mid(row.querySelector('.fr-icon svg path')),
		firstLine: text.getBoundingClientRect().top + parseFloat(getComputedStyle(text).lineHeight) / 2,
	}
})

/** the glyph sits in the middle of its button and on the middle of the folder icon and the name's first line */
function expectCentred(p, at) {
	expect(p.glyph, `${at}: chevron glyph`).not.toBeNull()
	expect(Math.abs(p.glyph.x - p.button.x), `${at}: glyph across the button (glyph ${p.glyph.x}, button ${p.button.x})`).toBeLessThanOrEqual(1)
	expect(Math.abs(p.glyph.y - p.button.y), `${at}: glyph down the button (glyph ${p.glyph.y}, button ${p.button.y})`).toBeLessThanOrEqual(1)
	expect(Math.abs(p.glyph.y - p.icon.y), `${at}: glyph on the folder icon's middle (glyph ${p.glyph.y}, icon ${p.icon.y})`).toBeLessThanOrEqual(1)
	expect(Math.abs(p.glyph.y - p.firstLine), `${at}: glyph on the name's first line (glyph ${p.glyph.y}, line ${p.firstLine})`).toBeLessThanOrEqual(1)
}

test('E27 the expand chevron sits in the middle of its button and on one line with the folder icon, closed, open and loading', async ({ page, project }) => {
	await openAdmin(page)
	// a closed chevron on the top level, loading held back until it was measured
	const firstClosed = page.locator('.fr-tree__list .fr-row button.fr-chevron[aria-expanded="false"]').first()
	await expect(firstClosed).toBeVisible()
	// the same row after it opened: found by its folder's path
	const title = await firstClosed.evaluate(b => b.closest('.fr-row').querySelector('button.fr-name').title)
	const topName = page.locator('button.fr-name').and(page.getByTitle(title, { exact: true }))
	const top = page.locator('.fr-row').filter({ has: topName }).locator('button.fr-chevron')
	expectCentred(await chevronParts(topName), 'closed')
	if (!test.info().project.use.hasTouch) {
		await top.hover()
		await shot(page, 'E27-hover')
	}
	let release
	const held = new Promise(resolve => { release = resolve })
	await page.route(/\/api\/tree\?.*parent=/, async (route) => {
		await held
		await route.continue()
	})
	await press(page, top)
	await expect(top.locator('.loading-icon')).toBeVisible()
	const loading = await chevronParts(topName)
	expect(loading.spinner, 'spinner').not.toBeNull()
	expect(Math.abs(loading.spinner.x - loading.button.x), `spinner across the button (${loading.spinner.x}, ${loading.button.x})`).toBeLessThanOrEqual(1)
	expect(Math.abs(loading.spinner.y - loading.button.y), `spinner down the button (${loading.spinner.y}, ${loading.button.y})`).toBeLessThanOrEqual(1)
	release()
	await expect(top).toHaveAttribute('aria-expanded', 'true')
	await page.unroute(/\/api\/tree\?.*parent=/)
	// open: the chevron turned by 90°, still in the middle
	await expect(top.locator('.icon-vue svg path')).toBeVisible()
	await page.waitForTimeout(300)
	expectCentred(await chevronParts(topName), 'open')
	// alice's E2E-<project> (closed after "Expand all" is undone) and its open state deeper in the tree
	await press(page, page.getByRole('button', { name: 'Expand all' }))
	const mine = page.locator(`button.fr-name[title$="/E2E-${project}"]`)
	await expect(mine).toHaveCount(1)
	await page.waitForTimeout(300)
	expectCentred(await chevronParts(mine), `E2E-${project} open`)
	await shot(page, 'E27-open')
})
