/**
 * SPDX-FileCopyrightText: 2026 hotochan123
 * SPDX-License-Identifier: AGPL-3.0-or-later
 *
 * Playwright configuration of the browser E2E tests. Runs inside the container started by
 * dev/e2e/run.sh (E2E_BASE, E2E_ADMIN_PASS, E2E_USER_PASS, E2E_OUT come from there).
 * Projects: three devices × light and dark. Every project works on its own seeded folders
 * E2E-<project>/… of alice (run.sh), so projects can run in parallel.
 */
import { defineConfig } from '@playwright/test'

const OUT = process.env.E2E_OUT || 'out'

const DEVICES = {
	laptop: { viewport: { width: 1366, height: 768 }, hasTouch: false, isMobile: false },
	tablet: { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: false },
	phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 },
}

const projects = []
for (const [device, use] of Object.entries(DEVICES)) {
	for (const colorScheme of ['light', 'dark']) {
		projects.push({ name: `${device}-${colorScheme}`, use: { ...use, colorScheme } })
	}
}

export default defineConfig({
	testDir: '.',
	testMatch: '*.spec.mjs',
	outputDir: `${OUT}/results`,
	retries: 0,
	// one worker: Nextcloud on SQLite answers parallel sessions with "database is locked"
	workers: 1,
	globalSetup: './lib/global-setup.mjs',
	fullyParallel: false,
	timeout: 90_000,
	expect: { timeout: 15_000 },
	reporter: [['list'], ['html', { outputFolder: `${OUT}/report`, open: 'never' }]],
	use: {
		baseURL: process.env.E2E_BASE,
		browserName: 'chromium',
		locale: 'en-US',
		timezoneId: 'UTC',
		acceptDownloads: true,
		actionTimeout: 15_000,
		navigationTimeout: 45_000,
		// no traces: they would record the admin password typed into the confirmation dialog
		trace: 'off',
		screenshot: 'only-on-failure',
	},
	projects,
})
