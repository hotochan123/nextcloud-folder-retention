<!--
  - SPDX-FileCopyrightText: 2026 hotochan123
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
# Folder Retention – administration

The safety model, the settings, migration, the `occ` commands and all known
limits. Step-by-step installation, update, downgrade and removal are in the
administrator guide [`INSTALL.md`](../INSTALL.md); an overview of the app is in
the [README](../README.md).

- [Safety model](#safety-model)
- [Requirements](#requirements)
- [Configuration](#configuration)
- [Deletion date in the Files app](#deletion-date-in-the-files-app)
- [Migration](#migration)
- [occ commands](#occ-commands)
- [Known limits](#known-limits)

## Safety model

The app is built so that a mistake costs a trip to the trash bin, not data.

- **Simulation mode is on after installation.** Expired files are only logged
  as "simulation". Switching simulation off needs password confirmation;
  disabling or removing the app switches it back on, so a reinstall never
  starts deleting by itself.
- **Both default rules start with "never delete"** on a new installation.
- **Trash bin only, verified.** Each file is deleted in its owner's file
  system context, and the app checks afterwards that the trash bin entry
  exists. If it cannot verify it, the log says "permanently deleted — trash bin
  bypassed" and the app **blocks that area**: nothing is deleted there until an
  admin lifts the block (settings page or `occ folder_retention:run
  --unblock=<key>`). Same-named files in the same second, which Nextcloud would
  let overwrite each other in the trash bin, are spaced out and re-checked.
- **Real deletion only from system cron or occ.** In the AJAX and Webcron
  modes the job runs in an anonymous web request whose headers could make
  Nextcloud bypass the trash bin; there the app neither deletes nor simulates
  and shows a banner instead.
- **Fresh check before each deletion.** Location, rule and date are resolved
  again right before a file is moved; a file moved or changed in the meantime
  (modification time, size or etag) is skipped. Files ending in `.part` and
  folders are never deleted; shares are evaluated through the owner, never
  deleted through a share mount.
- **Quota-aware.** If the trash bin would purge the file at once because of
  quota or `trashbin_size`, the file stays.
- **Restores are respected.** A file restored from the trash bin starts a new
  period from the moment the app sees it again.
- **Notice before deletion.** Under a rule with "notify" a file is deleted at
  the earliest one day after a real notice was logged for it (simulation
  notices do not count), checked again right before the deletion. A file whose
  recipients all could not be reached is not noticed and so not deleted; the
  next run tries again.
- **Optional deletion limit.** At most this many files per run; reaching it
  halts deletion until an admin resumes it.
- **One run at a time.** `occ folder_retention:run` and the background job
  share a lease; switching simulation on takes effect even in a run that is
  already going.

More on the safety block, same file names and the deletion limit:
[`INSTALL.md`](../INSTALL.md#5-watch-the-simulation-then-go-live).

## Requirements

| What | Requirement |
|---|---|
| Nextcloud | 34 or 35 |
| PHP | 8.2 or newer |
| Background jobs | **System cron** — with AJAX or Webcron the app does nothing (see above) |
| Trash bin | "Deleted files" (files_trashbin) enabled for the accounts whose folders have rules |
| Optional | Team folders (groupfolders) |

Quota, trash bin size and the maintenance window:
[`INSTALL.md`](../INSTALL.md#1-requirements).

## Configuration

Everything is in **Administration settings → Folder Retention**:

1. Mark work-space accounts (an account appears after its first login).
2. Set the two default rules — both start with "never delete".
3. Attach rules to folders; choose the period, whether it applies to
   subfolders, and whether it counts from arrival in Nextcloud or from the last
   modification. Add "never delete" exceptions on subfolders.
4. Check the effect with "Show affected files" or `occ folder_retention:run
   --dry-run`.
5. Optionally switch on the retention tags. The deletion date in the Files app
   is on by default.

Settings stored in the app config: `simulation_mode` (boolean),
`log_retention_days` (30, 90, 180, 365, 730 or 1825; default 365),
`deletion_limit` (files per run, 0 = no limit), `files_info` (deletion date in
the Files app, default on) and `job_time_budget` (seconds per background job
call). Details and the matching `occ config:app:set` lines:
[`INSTALL.md`](../INSTALL.md#4-set-up) and
[`INSTALL.md`](../INSTALL.md#6-useful-commands-and-settings).

## Deletion date in the Files app

Files with a deletion date show it next to their name ("Oct 29", "in 3 days",
"Due"); the sidebar has a **Deletion** tab (date, rule, reference date, where
the rule is set). The value is the WebDAV property
`{http://nextcloud.org/ns}folder-retention` (JSON), computed per folder listing
only when a client requests it — sync clients never do. It is a forecast: a
rule change, simulation mode, the deletion limit or a lock postpones the real
deletion, and the tab says which of these applies. Accounts that reach a file
through a share see the date but not the names of the owner's folders.
Switching `files_info` off (settings page or occ) removes both the badge and
the tab.

## Migration

Switching from simulation to real deletion — and from an existing retention
setup — in this order:

1. **Watch the simulation.** Leave simulation mode on for at least one, better
   several daily runs and read the log on the settings page (status "Would
   delete"). `occ folder_retention:run --dry-run` shows the current state
   without writing to the log.
2. **Switch off the old deletion.** If Flow rules or the Retention app
   (files_retention) delete files on this instance, disable them first —
   otherwise two systems delete in parallel, and files the old rules remove
   show up neither in this app's log nor in its safety checks.
3. **Check the cron mode.** Administration settings → Basic settings →
   Background jobs must be "Cron".
4. **Switch simulation off** on the settings page (password confirmation).
   From the next daily run on, expired files go to the trash bin.

To pause again at any time:

```bash
occ config:app:set folder_retention simulation_mode --value=1 --type=boolean
```

Updating from 0.7.x, downgrading and removing are described in
[`INSTALL.md`](../INSTALL.md#7-update).

## occ commands

```bash
occ folder_retention:run [--dry-run] [--rule=ID] [--unblock=KEY]
occ folder_retention:tags [--folder=ID] [--remove]
```

- `folder_retention:run` — a complete run now, like the background job.
  `--dry-run` only shows what would be deleted and writes nothing to the log;
  `--rule=ID` limits the run to files governed by that rule; `--unblock=KEY`
  only lifts the safety block of that area (the key is shown by every run,
  repeatable) and deletes nothing. Real deletion follows `simulation_mode`. It
  refuses to start while the background job holds the lease.
- `folder_retention:tags` — sync the retention tags; `--folder=ID` for one
  folder and its contents, `--remove` takes all retention tags off all files.

## Known limits

- **Versions under cron.** When a file is moved to the trash bin, its
  versions go with it in the normal case, and the quota check counts them. In
  a background job without a logged-in user, Nextcloud core may handle
  versions differently; this has not been fully verified.
- **Vetoes are detected only afterwards.** Another app can veto the trash bin
  move (`MoveToTrashEvent`), after which Nextcloud deletes the file
  permanently. The app cannot prevent that; it detects the missing trash
  entry afterwards, logs "permanently deleted" and blocks the area.
- External storages are not evaluated.
- Files from shared folders land in the trash bin of the owning account; for
  Team folders the trash bin and the activity stream name a member as the one
  who deleted (the app's log says who really did).
- Many files with the same name in one trash bin make a run slower (one per
  second).
- **Notices depend on other apps.** Creators and editors come from the
  Activity app (its entries expire, by default after a year) and from the
  version authors; without either only the owner of a personal folder is
  found. With the Notifications app disabled nobody is notified; the log says
  so and the files are still deleted a day after that notice.
