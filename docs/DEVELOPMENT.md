<!--
  - SPDX-FileCopyrightText: 2026 hotochan123
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
# Folder Retention – development

Building, testing, the test tools and the release archive. An overview of the
app is in the [README](../README.md).

## Structure

Sources: PHP in `lib/` and `templates/`, Vue 3 frontend in `src/` (built with
Vite into `js/`, which is not committed), translations in `l10n/`, PHPUnit
tests in `tests/Unit/`, JavaScript unit tests next to the sources
(`src/**/*.test.js`), development tools in `dev/`.
`src/css/soothing/` is an unchanged copy of the Soothing design system
(`tokens.css`, `components.css`, IBM Plex Mono); replace it as a whole when
Soothing changes. The build drops its `@font-face` rules and `src/fonts.js`
registers the fonts from `js/fonts/` instead (see `vite.config.js`).

## Building and testing

Node and Composer run in containers, so nothing has to be installed on the
host:

```bash
# frontend: install, build, unit tests
docker run --rm -v "$PWD":/app -w /app node:24-alpine sh -c 'npm ci && npm run build && npm test'

# translations: merge l10n/.php-de.json + l10n/.js-de.json into l10n/de.json,
# generate l10n/de.js, then check that every source string is translated
docker run --rm -v "$PWD":/app -w /app node:24-alpine sh -c 'npm run l10n && npm run l10n:check'

# PHP unit tests (against the OCP stubs of nextcloud/ocp)
docker run --rm -v "$PWD":/app -w /app composer:2 sh -c 'composer install -q && vendor/bin/phpunit -c tests/phpunit.xml'

# integration harness against a throw-away Nextcloud (SQLite, ~8 minutes)
dev/it/run.sh                                  # nextcloud:34.0.4-apache
DB=pgsql dev/it/run.sh                         # PostgreSQL instead (also mariadb, mysql)
DB=all dev/it/run.sh                           # all four databases in parallel
IMAGE=nextcloud:35.0.1-apache dev/it/run.sh    # Nextcloud 35

# browser end-to-end tests (Playwright) against a throw-away Nextcloud (~3 minutes);
# needs the nc-factory dev stack (factory/devstack.sh) next to the repo and a built js/
dev/e2e/run.sh

# App Store screenshots into screenshots/ (~3 minutes)
dev/shots/run.sh

# acceptance data set as on a real server into a RUNNING dev stack (~20 seconds)
dev/abnahme/seed.sh frta
```

The harness ([`dev/it/README.md`](../dev/it/README.md)) starts its own
containers, never touches another instance and replays the data-loss
scenarios of the safety review (trash bin per account, restores, sync dates,
quota, same-named files, web cron, updates, encryption in Team folders) on
SQLite, PostgreSQL, MariaDB and MySQL. Its scenario S41 is the deletion
comparison run before every release (`OLD_REV=v<last> ONLY=S41 DB=all
dev/it/run.sh`): the same set of files under the last release and the working
tree over six simulated days, each file's fate fixed beforehand; any deviation
stops the release. The browser tests
([`dev/e2e/README.md`](../dev/e2e/README.md)) drive the admin page and the
Files app in Chromium at laptop, tablet and phone sizes, light and dark, with
touch on tablet and phone, also with Team folders. The screenshot script is
described in [`dev/shots/README.md`](../dev/shots/README.md). The acceptance data set
([`dev/abnahme/README.md`](../dev/abnahme/README.md)) fills a running dev stack
with a large tree, long Unicode names, OIDC-style accounts, Team folders, rules
on many levels and a long log; the acceptance run before every release loads it.

## Continuous integration

`.github/workflows/ci.yml` runs on every push to `main` and on pull requests:
it builds the bundle, runs the JavaScript unit tests, checks the translations,
checks the syntax of the build and shell scripts, validates `appinfo/info.xml`
against the App Store schema, and runs a PHP syntax check and PHPUnit on
Nextcloud 34 (PHP 8.2 and 8.5) and Nextcloud 35 (PHP 8.3 and 8.5). The
integration harness and the browser tests need Docker and a throw-away
Nextcloud and are run by hand.

## Translations

The source language is English. UI strings go through `t('folder_retention',
'…')` / `n('folder_retention', …)` in `src/` and `$l->t('…')` / `->n(…)` in
PHP; the German translation lives in `l10n/de.json` (`l10n/de.js` is
generated).

## Release archive

The maintainer builds, signs and uploads releases with their own release
tooling, outside this repository. The archive holds only what the app needs
at runtime (`appinfo`, `img`, `js`, `l10n`, `lib`, `templates` plus
`README.md`, `INSTALL.md`, `CHANGELOG.md` and `LICENSE`), without sources and
source maps.
