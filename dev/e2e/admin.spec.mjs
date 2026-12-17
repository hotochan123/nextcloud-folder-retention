/**
 * SPDX-FileCopyrightText: 2026 hotochan123
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * Admin settings page: E01 set a rule, E02 change it, E03 preview, E04 Upcoming, E05 Log with
 * filters and CSV export, E06 simulation mode, E08 theme (admin page part); Team folders: E09 a rule,
 * E10 the default rule for Team folders, E12 Upcoming and Log.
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
	const dialog = page.getByRole('dialog', { name: /Affected files/ })
	await expect(dialog).toBeVisible()
	const row = dialog.locator('tr', { hasText: `old-${project}.pdf` })
	await expect(row).toBeVisible()
	await expect(row).toContainText('30 days')
	if (test.info().project.use.hasTouch) {
		await press(page, dialog.getByRole('button', { name: 'Close' }).first())
	} else {
		await page.keyboard.press('Escape')
	}
	await expect(dialog).toBeHidden()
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
		expect(row.x + row.width, 'the wrapped name stays left of the period badge').toBeLessThanOrEqual(badge.x + 1)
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
	const prevRow = dialog.locator('tr', { hasText: 'akte-hex.pdf' })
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
