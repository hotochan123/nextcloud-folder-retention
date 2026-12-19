# Browser end-to-end tests (dev/e2e)

Playwright cases against a **throwaway Nextcloud** for the admin page and the deletion
date in the Files app. Runs as the factory check `e2e` (`factory.json`, after `build`).

```bash
npm run build                          # the tests use js/ of the working tree
dev/e2e/run.sh                         # own stack, ≈ 3 minutes, removed afterwards
E2E_NS=frta dev/e2e/run.sh             # a running SQLite stack of the nc-factory, left standing
dev/e2e/run.sh --project phone-dark --grep E07     # arguments go to `playwright test`
```

What `run.sh` does:

1. starts a stack with the nc-factory's `factory/devstack.sh` (`NCF_HOME`, default: the first
   `nc-factory` folder beside a parent of the repo), SQLite, namespace `fre<4 random chars>`, the
   first free port of 18700–18799; only that namespace is taken down at the end (also on errors,
   Ctrl-C and TERM), never one given with `E2E_NS`;
2. seeds alice's folders per project `E2E-<project>/` (`Rules/`, `Due/old-<project>.pdf` 400 days
   old, `Soon/soon-<project>.txt` due in 2 days, `plain-<project>.txt` without a folder rule;
   rules of 30 days on `Due` and `Soon`, the folders `Archiv Kundenkorrespondenz Jahrgang 2023`/`2024` and one with a 131-character German name (E20), `Long/` with three long file names and `brief.txt` with the foreign tag "Client Atlas" under a 30-day rule,
   files aged with `dev/it/sql.php`), turns the retention tags on and syncs them, and runs one simulated
   `occ folder_retention:run`, which fills the log; with groupfolders also a Team folder `Team-<project>`
   per project (alice is a member of group `e2e-team`) with `Rules/team-a.txt` and
   `Due/team-due-<project>.pdf` 400 days old under a rule of 30 days. groupfolders is the GitHub source
   tarball (never the App Store) from the cache shared with `dev/it` and `dev/shots`
   (`dev/lib/groupfolders.sh`, `FRET_GF_CACHE`, default `~/.cache/folder_retention/groupfolders`):
   GitHub is only asked for a newer release matching the Nextcloud version, without GitHub the newest
   cached one is used; the output names it (`groupfolders v22.0.6 (cache)`). With neither, run.sh prints
   `e2e: Team folder cases skipped: <reason>` and E09–E12 are skipped;
3. runs Playwright 1.49.1 in `mcr.microsoft.com/playwright:v1.49.1-jammy` (container
   `fret-e2e-<pid>`, on the stack's network, as uid 47002 without a host account, `dev/e2e`
   read-only); passwords reach it through a temporary env file only. npm's cache lives in the
   volume `fret-e2e-npm`.

Results: `dev/e2e/out/` (list output on stdout, HTML report in `out/report`, screenshots of
failed cases in `out/results`; no traces, they would record the typed admin password).
Exit code: Playwright's (0 all passed, 1 failures), 2 if the stack or `js/` is missing.

## Projects

Every case runs in six projects, one worker after the other (SQLite answers parallel sessions
with "database is locked"); each project works on its own seeded folders.

| Project | Viewport | Input |
|---|---|---|
| `laptop-light`, `laptop-dark` | 1366×768 | mouse, keyboard |
| `tablet-light`, `tablet-dark` | 820×1180 | touch (`tap`) |
| `phone-light`, `phone-dark` | 390×844, mobile | touch (`tap`) |

Dark = `prefers-color-scheme: dark`, which Nextcloud's default theme follows. admin and alice log
in once through the login form (`lib/global-setup.mjs`); a case fails on any uncaught page error.

## Cases

| ID | File | Checks |
|---|---|---|
| E01 | admin.spec.mjs | set a preset rule on a folder, password confirmation, saved after reload (tree + API) |
| E02 | admin.spec.mjs | change it to 3 days from the last modification; Discard restores the saved state |
| E03 | admin.spec.mjs | "Show affected files" lists the due file with its rule; the dialog closes |
| E04 | admin.spec.mjs | Upcoming (arrow keys on the laptop): "Next 7 days" and "Already due", search |
| E05 | admin.spec.mjs | Log: search, status filter, CSV export (header + the file), empty filter result |
| E06 | admin.spec.mjs | simulation mode: cancelled password keeps it on, off and on again with the password (only `laptop-light`, the mode is global; the others check the switch is reachable) |
| E07 | files.spec.mjs | badge "Due" / "in 2 days" (phone: the entry in the row's action menu), opens the "Deletion" sidebar tab; no badge without a rule |
| E08 | both | main background fits light/dark, heading contrast ≥ 4.5:1 |
| E09 | admin.spec.mjs | Team folder: set a preset rule on `Team-<project>/Rules`, saved after reload (tree + API) |
| E10 | admin.spec.mjs | change the default rule for Team folders, the Team folder root shows it; the saved default rule is put back afterwards (also on failure) |
| E11 | files.spec.mjs | Team folder member alice: badge "Due" (phone: menu entry) on `team-due-<project>.pdf`, opens the "Deletion" tab |
| E12 | admin.spec.mjs | Upcoming ("Already due") and Log ("Would delete") list the Team folder file under `Team-<project>` |
| E16 | files.spec.mjs | `Long/`: the foreign tag on `brief.txt` stays visible; every file name keeps ≥ 160 px or shows whole (laptop 1440 × 900 with and without sidebar, tablet, phone); laptop without sidebar shows tag and date text, with the sidebar (and on the tablet) the app's tag leaves the row and the date shows its icon only, the full text in `aria-label`; a 560 px window without sidebar (`narrow`) keeps the clock icon, hides the Modified column and keeps names ≥ 160 px or whole; tablet with sidebar (portrait and landscape) hides the date and the Modified column, closing the sidebar brings both back |
| E17 | admin.spec.mjs | the detail panel beside a long tree (laptop 1366 and tablet sideways 1280, in a 500 px window): reached only by wheel and finger swipe, it stays whole inside the window with the tree at its end and scrolls inside, the bar with Save is in view and not covered, Tab shows the focused switch above the bar, the shadow goes at the panel's end; a click (tablet: tap) on the visible part of a "Period counts from" button half under the bar selects it and the panel does not move; saving with the password works; in a 1400 px window no inner scroll |
| E18 | admin.spec.mjs | every control of the detail panel of `E2E-<project>` (with "2 weeks" chosen: presets, custom period, Applies to, its deviating rules (Due, Soon, Long, and Rules after E01), Period counts from, notify switch, Show affected files, Discard, Save last), in the project's own window with the tree longer than it, reached one by one only by wheel (laptop, over the panel) or finger swipe (tablet, phone): fully in view and not covered; on the laptop the chosen folder does not move while the panel scrolls, and again with the tree at its end; Discard leaves no rule |
