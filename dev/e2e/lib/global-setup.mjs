/**
 * SPDX-FileCopyrightText: 2026 hotochan123
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * Logs admin and alice in once through the login form and keeps their sessions
 * (storageState) for all cases: one login per test was slow and, on SQLite, ran into
 * "database is locked".
 */
import { chromium } from '@playwright/test'
import { ADMIN_PASS, STATE, USER_PASS } from './fixtures.mjs'

export default async function globalSetup(config) {
	const baseURL = config.projects[0].use.baseURL
	const browser = await chromium.launch()
	for (const [user, pass] of [['admin', ADMIN_PASS], ['alice', USER_PASS]]) {
		const context = await browser.newContext({ baseURL, locale: 'en-US' })
		const page = await context.newPage()
		await page.goto('/index.php/login')
		await page.locator('#user').fill(user)
		await page.locator('#password').fill(pass)
		await page.locator('#password').press('Enter')
		await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 60_000 })
		await context.storageState({ path: STATE[user] })
		await context.close()
	}
	await browser.close()
}
