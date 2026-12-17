/**
 * SPDX-FileCopyrightText: 2026 hotochan123
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * Shared fixtures and helpers of the E2E cases:
 *  - `page` fails the case on any uncaught page error (pageerror);
 *  - `project` is the name of the running project (laptop-light …), which is also the suffix
 *    of the seeded folders E2E-<project>/;
 *  - press() taps on touch devices and clicks with the mouse elsewhere;
 *  - asUser(), confirmPassword(), theme helpers.
 */
import { test as base, expect } from '@playwright/test'

export const ADMIN_PASS = process.env.E2E_ADMIN_PASS
export const USER_PASS = process.env.E2E_USER_PASS
export const ADMIN_URL = '/index.php/settings/admin/folder_retention'

// sessions of the global setup (lib/global-setup.mjs); outside out/ so no report ever carries a cookie
export const STATE = { admin: '/tmp/e2e-state-admin.json', alice: '/tmp/e2e-state-alice.json' }

export const test = base.extend({
	project: async ({}, use, testInfo) => {
		await use(testInfo.project.name)
	},
	page: async ({ page }, use) => {
		const errors = []
		page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 300)))
		await use(page)
		expect(errors, 'uncaught errors on the page').toEqual([])
	},
})
export { expect }

/** Tap on touch devices, click elsewhere. */
export async function press(page, locator) {
	await locator.scrollIntoViewIfNeeded()
	if (test.info().project.use.hasTouch) {
		await locator.tap()
	} else {
		await locator.click()
	}
}

/** Use the session of `user` (admin, alice) kept by the global setup, in a describe block or file. */
export function asUser(user) {
	test.use({ storageState: STATE[user] })
}

/**
 * Make the next action that needs password confirmation ask for it: right after a login,
 * Nextcloud's client skips the dialog for 30 minutes (Lax mode).
 */
export async function forcePasswordPrompt(page) {
	await page.evaluate(() => { window.nc_lastLogin = 0 })
}

/** The password confirmation dialog of @nextcloud/password-confirmation. */
export function passwordDialog(page) {
	return page.getByRole('dialog').filter({ has: page.locator('input[type="password"]') })
}

/** Fill and confirm the password dialog, wait until it is gone. */
export async function confirmPassword(page, pass = ADMIN_PASS) {
	const dialog = passwordDialog(page)
	await expect(dialog).toBeVisible()
	await dialog.locator('input[type="password"]').fill(pass)
	await dialog.locator('input[type="password"]').press('Enter')
	await expect(dialog).toBeHidden()
}

/** Relative luminance (WCAG) of a CSS color "rgb(…)" / "#rrggbb". */
export function luminance(color) {
	let rgb
	const hex = color.trim().match(/^#([0-9a-f]{6})$/i)
	if (hex) {
		rgb = [0, 2, 4].map(i => parseInt(hex[1].slice(i, i + 2), 16))
	} else {
		rgb = color.match(/[\d.]+/g).slice(0, 3).map(Number)
	}
	const [r, g, b] = rgb.map(v => {
		const c = v / 255
		return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
	})
	return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrast(a, b) {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
	return (hi + 0.05) / (lo + 0.05)
}

/** Background luminance of the page's main area (--color-main-background) must fit the project's scheme. */
export async function expectTheme(page) {
	const scheme = test.info().project.use.colorScheme
	const bg = await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--color-main-background'))
	expect(bg, '--color-main-background').not.toBe('')
	const lum = luminance(bg)
	if (scheme === 'dark') {
		expect(lum, `main background ${bg} in dark`).toBeLessThan(0.2)
	} else {
		expect(lum, `main background ${bg} in light`).toBeGreaterThan(0.8)
	}
	return bg
}

/**
 * Team folder cases: skipped (with run.sh's reason) when groupfolders could not be installed –
 * neither in the shared cache nor on GitHub. Call at the top of the case.
 */
export function needTeamFolders() {
	test.skip(process.env.E2E_GF !== '1', `Team folders not available: ${process.env.E2E_GF_WHY || 'groupfolders missing'}`)
}
