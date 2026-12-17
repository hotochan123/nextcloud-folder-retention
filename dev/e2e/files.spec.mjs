/**
 * SPDX-FileCopyrightText: 2026 hotochan123
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * Files app: E07 deletion date badge and the "Deletion" sidebar tab, E08 theme (Files part), E11 the
 * deletion date in a Team folder for a member, E16 room for the file name in a narrow list.
 * Seed (dev/e2e/run.sh), per project p: alice's E2E-p/Due/old-p.pdf (due), E2E-p/Soon/soon-p.txt
 * (due in 2 days, rule 30 days), E2E-p/plain-p.txt (no folder rule, defaults "never"), E2E-p/Long/ with
 * three long names under a 30-day rule and the retention tags on.
 */
import { asUser, expect, expectTheme, needTeamFolders, press, test } from './lib/fixtures.mjs'

const ACTION = 'folder_retention-deletion-date'

async function openDir(page, dir) {
	await page.goto(`/index.php/apps/files/files?dir=${encodeURIComponent(dir)}`)
	await expect(page.locator('[data-cy-files-list-row-name]').first()).toBeVisible()
}

const row = (page, name) => page.locator(`[data-cy-files-list-row-name="${name}"]`)
const badge = (page, name) => row(page, name).locator(`[data-cy-files-list-row-action="${ACTION}"]`)

/**
 * The deletion date of a row: an inline badge next to the name; on a phone the Files app shows no
 * inline actions, the entry sits in the row's action menu ("…"), which this opens.
 */
async function deletionEntry(page, name) {
	if (!test.info().project.use.isMobile) {
		return badge(page, name)
	}
	await press(page, row(page, name).locator('[data-cy-files-list-row-actions] button').first())
	return page.locator(`[data-cy-files-list-row-action="${ACTION}"] >> visible=true`)
}

asUser('alice')

test('E07 deletion date in the Files app', async ({ page, project }) => {
	await openDir(page, `/E2E-${project}/Due`)
	const old = await deletionEntry(page, `old-${project}.pdf`)
	await expect(old).toBeVisible()
	// the inline badge reads "Due"; the menu entry on a phone shows the badge's title with the date and rule
	const mobile = test.info().project.use.isMobile
	await expect(old).toContainText(mobile ? /Moved to the trash bin on .*30 days/ : 'Due')

	await openDir(page, `/E2E-${project}/Soon`)
	const soon = await deletionEntry(page, `soon-${project}.txt`)
	await expect(soon).toBeVisible()
	await expect(soon).toContainText(mobile ? /Moved to the trash bin on .*30 days/ : 'in 2 days')

	// the badge opens the sidebar on the "Deletion" tab
	await press(page, soon)
	const tab = page.locator('folder_retention-files-sidebar-tab')
	await expect(tab).toBeVisible()
	await expect(tab).toContainText('30 days')
	await expect(tab.locator('dd').first()).not.toBeEmpty()

	await openDir(page, `/E2E-${project}`)
	await expect(row(page, `plain-${project}.txt`)).toBeVisible()
	const plain = await deletionEntry(page, `plain-${project}.txt`)
	await expect(plain).toHaveCount(0)
})

test('E08 Files app: theme', async ({ page, project }) => {
	await openDir(page, `/E2E-${project}`)
	await expectTheme(page)
})

test('E11 deletion date in a Team folder for a member', async ({ page, project }) => {
	needTeamFolders()
	// seed (dev/e2e/run.sh): Team-p/Due/team-due-p.pdf, 400 days old, rule 30 days; alice is a member
	await openDir(page, `/Team-${project}/Due`)
	const due = await deletionEntry(page, `team-due-${project}.pdf`)
	await expect(due).toBeVisible()
	const mobile = test.info().project.use.isMobile
	await expect(due).toContainText(mobile ? /Moved to the trash bin on .*30 days/ : 'Due')

	await press(page, due)
	const tab = page.locator('folder_retention-files-sidebar-tab')
	await expect(tab).toBeVisible()
	await expect(tab).toContainText('30 days')
})

const LONG = ['Landing page copy v3.docx', 'Quarterly campaign budget overview.pdf', 'Social media plan for the spring launch.txt']
const TAG = 'Retention: 30 days'

/** Width of the visible file name of a row, and whether it shows the whole name */
async function nameRoom(page, name) {
	return await row(page, name).locator('.files-list__row-name-text').evaluate((el) => ({
		width: Math.round(el.getBoundingClientRect().width),
		whole: [el, ...el.querySelectorAll('*')].every((e) => e.scrollWidth <= e.clientWidth + 1),
	}))
}

/** AK1/AK4: every long name is readable – at least 160 px or the whole name */
async function expectNamesReadable(page, where) {
	for (const name of LONG) {
		const room = await nameRoom(page, name)
		expect(room.width >= 160 || room.whole, `${where}: ${name} ${JSON.stringify(room)}`).toBe(true)
	}
}

/** Header cell of Nextcloud's Modified column */
const mtimeHead = (page) => page.locator('.files-list th.files-list__row-mtime')

/** Job 671: the Modified column is gone from header and rows */
async function expectNoMtime(page) {
	await expect(mtimeHead(page)).toBeHidden()
	for (const name of LONG) {
		await expect(row(page, name).locator('.files-list__row-mtime')).toBeHidden()
	}
}

const ownTag = (page, name) => row(page, name).locator(`.files-list__system-tag[data-systemtag-name="${TAG}"]`)
const badgeText = (page, name) => badge(page, name).locator('.button-vue__text')

test('E16 file names stay readable next to tag and deletion date', async ({ page, project }) => {
	const device = test.info().project.use
	if (!device.isMobile && !device.hasTouch) {
		// the laptop of the bug report: 1440 × 900
		await page.setViewportSize({ width: 1440, height: 900 })
	}
	await openDir(page, `/E2E-${project}/Long`)
	await expect(row(page, LONG[0])).toBeVisible()
	await expectNamesReadable(page, 'without sidebar')

	if (device.isMobile) {
		// phone: the Files app moves the date into the row menu and shows no tags
		await expect(ownTag(page, LONG[0])).toBeHidden()
		await expect(badge(page, LONG[0])).toHaveCount(0)
		return
	}
	// a foreign tag stays in the row (the phone shows no tags at all)
	await expect(row(page, 'brief.txt').locator('.files-list__system-tag[data-systemtag-name="Client Atlas"]')).toBeVisible()
	if (device.hasTouch) {
		// tablet, portrait: the tag steps back, the date keeps its text
		await expect(ownTag(page, LONG[0])).toBeHidden()
		await expect(badgeText(page, LONG[0])).toBeVisible()
	} else {
		// AK3: laptop without sidebar – tag and date text as before
		await expect(ownTag(page, LONG[0])).toBeVisible()
		await expect(badgeText(page, LONG[0])).toHaveText('in 3 days')
	}
	await page.screenshot({ path: test.info().outputPath('no-sidebar.png') })

	// job 671: a narrow window (Mac) or split screen (tablet) without the sidebar, list 560 px: the
	// clock icon stays in the row – nothing else would show the date there – and Nextcloud's Modified
	// column gives way to the name
	const size = page.viewportSize()
	await page.setViewportSize({ width: 560, height: size.height })
	await expect(page.locator('html')).toHaveAttribute('data-folder-retention-room', 'narrow')
	for (const name of LONG) {
		await expect(badge(page, name)).toBeVisible()
		await expect(badgeText(page, name)).toBeHidden()
		await expect(badge(page, name)).toHaveAttribute('aria-label', /Moved to the trash bin on .*30 days/)
	}
	await expectNoMtime(page)
	await expectNamesReadable(page, 'narrow window without sidebar')
	// the short name next to the foreign tag shows whole
	expect((await nameRoom(page, 'brief.txt')).whole, 'brief.txt next to Client Atlas').toBe(true)
	await page.screenshot({ path: test.info().outputPath('narrow-no-sidebar.png') })
	await page.setViewportSize(size)
	await expect(page.locator('html')).not.toHaveAttribute('data-folder-retention-room', 'narrow')
	await expect(mtimeHead(page)).toBeVisible()

	// open the sidebar through the date badge
	await press(page, badge(page, LONG[0]))
	await expect(page.locator('folder_retention-files-sidebar-tab')).toBeVisible()
	// laptop 1440 × 900: the list keeps 734 px, the tag leaves the row, the date keeps its text;
	// tablet: 520–545 px, the date leaves the row too (the open sidebar shows it)
	const tablet = device.hasTouch
	const tag = row(page, 'brief.txt').locator('.files-list__system-tag[data-systemtag-name="Client Atlas"]')
	await expect(page.locator('html')).toHaveAttribute('data-folder-retention-room', tablet ? 'tight' : 'compact')
	for (const name of LONG) {
		await expect(ownTag(page, name)).toBeHidden()
		if (tablet) {
			await expect(badge(page, name)).toBeHidden()
		} else {
			await expect(badgeText(page, name)).toBeVisible()
		}
	}
	// a foreign tag stays in the row
	await expect(tag).toBeVisible()
	if (tablet) {
		// job 671: the Modified column gives way to the name (header and rows), portrait and landscape
		await expectNoMtime(page)
		await expectNamesReadable(page, 'tablet portrait with sidebar')
		await page.screenshot({ path: test.info().outputPath('sidebar.png') })
		await page.setViewportSize({ width: size.height, height: size.width })
		await expect(page.locator('html')).toHaveAttribute('data-folder-retention-room', 'tight')
		await expectNoMtime(page)
		await expectNamesReadable(page, 'tablet landscape with sidebar')
		await page.screenshot({ path: test.info().outputPath('sidebar-landscape.png') })
		// closing the sidebar brings the column and the date back
		await press(page, page.locator('.app-sidebar__close'))
		await expect(page.locator('folder_retention-files-sidebar-tab')).toBeHidden()
		await expect(page.locator('html')).not.toHaveAttribute('data-folder-retention-room', 'tight')
		await expect(mtimeHead(page)).toBeVisible()
		await expect(row(page, LONG[0]).locator('.files-list__row-mtime')).toBeVisible()
		await expect(badge(page, LONG[0])).toBeVisible()
		return
	}
	// AK1: laptop 1440 × 900 with the sidebar open; the Modified column stays
	await expectNamesReadable(page, 'with sidebar')
	await expect(mtimeHead(page)).toBeVisible()
	await page.screenshot({ path: test.info().outputPath('sidebar.png') })

	// AK2: a smaller laptop (1280 × 800) with the sidebar: about 617 px, the date shows its icon only;
	// the whole text stays in aria-label and title
	await page.setViewportSize({ width: 1280, height: 800 })
	await expect(page.locator('html')).toHaveAttribute('data-folder-retention-room', 'minimal')
	for (const name of LONG) {
		await expect(ownTag(page, name)).toBeHidden()
		await expect(badge(page, name)).toBeVisible()
		await expect(badgeText(page, name)).toBeHidden()
		await expect(badge(page, name)).toHaveAttribute('aria-label', /Moved to the trash bin on .*30 days/)
	}
	await expect(tag).toBeVisible()
	await expect(mtimeHead(page)).toBeVisible()
	await page.screenshot({ path: test.info().outputPath('sidebar-1280.png') })
})
