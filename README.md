<!--
  - SPDX-FileCopyrightText: 2026 hotochan123
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
# Folder Retention – retention periods for Nextcloud folders
<!-- factory:ai-banner -->
> **Vibe-coded:** Folder Retention is written by AI coding agents (Anthropic's Claude Code),
> not by hand. The maintainer sets the goals, makes the product decisions and tries
> the app out in the browser; there has been no independent human code review and
> no security audit. Details: [How this app is built](#how-this-app-is-built-ai-disclosure).
<!-- /factory:ai-banner -->

Folder Retention lets Nextcloud administrators attach a retention period —
"delete after 2 weeks", "never delete" — to folders: personal folders, folders
of shared work-space accounts and Team folders (groupfolders). Subfolders
inherit the rule or carry their own exceptions.

A daily background job checks every file against the rule of the folder it is
in now and moves expired files to the **trash bin**, never past it. After
installation the app only simulates, so you can read in its log what it would
delete before anything is deleted.

![The folder tree with the rule of each folder](screenshots/01-folder-tree.png)

**Status:** version 0.9.2 is in the Nextcloud App Store. What changed in each
version is in the [changelog](CHANGELOG.md).

- [Features](#features)
- [Requirements](#requirements)
- [Installation](#installation)
- [Known limits](#known-limits)
- [Development](#development)
- [How this app is built (AI disclosure)](#how-this-app-is-built-ai-disclosure)
- [Licence](#licence)

Every feature in detail: [`docs/FEATURES.md`](docs/FEATURES.md). The safety
model, settings, migration, `occ` commands and all known limits for
administrators: [`docs/ADMIN.md`](docs/ADMIN.md); the step-by-step
administrator guide is [`INSTALL.md`](INSTALL.md).

## Features

- **Rules on folders:** a period in days, weeks or months, or "never", for a
  folder and its subfolders or for this level only; the nearest rule above a
  file wins. Two default rules cover everything else.
- **Notice before deletion:** per rule, the people who worked on the files
  get a Nextcloud notification one day before deletion, at most one a day.
- **Work-space accounts:** function accounts shared with groups follow the
  general default rule instead of the personal one.
- **Fair reference date:** a period counts from when a file arrived in
  Nextcloud (or, per rule, from its last modification), not from the date a
  sync client sends along.
- **Safe by design:** simulation mode after installation, trash bin only and
  checked afterwards, a block on an area if a file was ever deleted past the
  trash bin, an optional limit of deletions per run.
- **Admin page:** a folder tree with the rule of each folder, a preview of the
  affected files, upcoming deletions and a log with filters and CSV export.
- **For users:** the deletion date next to each file in the Files app and in
  a sidebar tab, and optional tags such as "Retention: 2 weeks".
- **occ commands** for a run, a dry run and the tags.
- **Languages:** English and German.

## Requirements

Nextcloud 34 or 35 and PHP 8.2 or newer. Background jobs must run through
**system cron**: with AJAX or Webcron the app neither deletes nor simulates.
The "Deleted files" app (files_trashbin) must be enabled for the accounts
whose folders have rules. Team folders (groupfolders) are supported but not
required.

## Installation

An administrator installs Folder Retention from the Nextcloud App Store: on
the Apps page of Nextcloud, search for "Folder Retention", or run
`occ app:install folder_retention`. Afterwards check what would be deleted —
this deletes nothing:

```bash
occ folder_retention:run --dry-run
```

Then set the rules under **Administration settings → Folder Retention**, watch
the simulation for a few days and only then switch it off; the order is in
[`docs/ADMIN.md`](docs/ADMIN.md#migration).

From source: clone the repository into a writable app directory (usually
`custom_apps/folder_retention`), build the frontend with `npm ci && npm run
build` (Node.js 24) and enable it with `occ app:enable folder_retention`.
Installing from a release archive, updates and removal are described in
[`INSTALL.md`](INSTALL.md).

## Known limits

The most important ones; the full list is in
[`docs/ADMIN.md`](docs/ADMIN.md#known-limits).

- **Vetoes are detected only afterwards.** If another app vetoes the move to
  the trash bin, Nextcloud deletes the file permanently; the app notices it
  afterwards, logs it and blocks the area.
- **Versions under cron** have not been fully verified.
- **External storages** are not evaluated.
- **Team folders:** the trash bin and the activity stream name a member as the
  one who deleted; the app's log says who really did.

## Development

```
npm ci && npm run build     # the bundle in js/ (Node.js 24)
npm test                    # JavaScript unit tests
npm run l10n:check          # translations complete
vendor/bin/phpunit -c tests/phpunit.xml   # PHPUnit (after composer install)
dev/it/run.sh               # data-loss scenarios against a throw-away Nextcloud
dev/e2e/run.sh              # browser tests (Playwright)
```

Running everything in containers, the integration harness, the browser tests,
CI and the release archive are described in
[`docs/DEVELOPMENT.md`](docs/DEVELOPMENT.md).

## How this app is built (AI disclosure)
<!-- factory:ai-about -->
Folder Retention is vibe-coded. The maintainer ([hotochan123](https://github.com/hotochan123))
does not write the code by hand. They set the goals, make the product decisions
and try the app out in the browser. Everything else is written by AI coding
agents:

- all code – PHP, JavaScript/Vue, CSS and the database migrations;
- the tests and the development tools;
- the documentation, including this README, and the translations.

**Tool and models.** The agents run in Anthropic's Claude Code. The private
development history up to this release has 129 commits (merges not
counted), from 4 October 2026 to 19 December 2026. Each commit written by an agent carries a
`Co-Authored-By` trailer naming the model: Claude Opus 5.5 (124 commits). 5 commits without such a trailer came from people by hand (contributions through the public repository). Development began on 25 September 2026 in an earlier private repository, also with Claude Opus 5.5.

**How a change is made.** The maintainer decides what goes in, in question
rounds with an agent. Each change then runs as one job of an automated
pipeline: an agent writes a short specification with acceptance criteria,
builds the change with tests, runs the checks and reviews its own change; a
second agent that has not seen the work reviews it again for correctness,
security and usability, and only then is it merged. The maintainer tries the
result in the browser before a release.
<!-- /factory:ai-about -->

**Verification.** Folder Retention deletes files, so its tests concentrate on
what could lose data. It is checked by PHPUnit tests, JavaScript unit tests for
the frontend logic, an integration harness that replays the data-loss
scenarios (trash bin per account, restores, sync dates, quota, same-named
files, web cron, updates, encryption in Team folders) against a throw-away
Nextcloud 34 or 35 on SQLite, PostgreSQL, MariaDB and MySQL, and browser tests
with Playwright for the admin page and the Files app at laptop, tablet and
phone sizes. CI (`.github/workflows/ci.yml`) builds the bundle, checks the
translations, the script syntax and `info.xml` against the App Store schema,
and runs the JavaScript unit tests and PHPUnit on Nextcloud 34 and 35. The
integration harness and the browser tests need Docker and are run by hand.
Version 0.8 came out of a safety review of 0.7.4 by AI agents of the same
kind, followed by further review rounds; the fixes are listed in the
[changelog](CHANGELOG.md).

<!-- factory:ai-outro -->
**History.** This public repository gets one commit per release, exported from
the private development repository; the development history, with the job
files of the pipeline, stays private. The code is the same.

**What this means for you.** All tests and reviews above were written or done
by AI agents of the same kind, so they check the code against the agents' own
reading of the requirements. There has been **no independent human code review
and no security audit.** Evaluate Folder Retention yourself before you rely on it,
especially for anything sensitive or open to the internet. Issues and reviews
are welcome ([issue tracker](https://github.com/hotochan123/nextcloud-folder-retention/issues)); how to report a
security problem: [`SECURITY.md`](SECURITY.md).
<!-- /factory:ai-outro -->

## Licence

AGPL-3.0-or-later, see [`LICENSE`](LICENSE). Folder Retention comes without
any warranty; it deletes files, so keep backups and keep simulation mode on
until the log shows exactly what you expect. The licences of the bundled
JavaScript libraries are listed in `js/folder_retention-main.mjs.license`.

Folder Retention is an independent project and is not affiliated with any
other product or company of a similar name.
