<!--
  - SPDX-FileCopyrightText: 2026 hotochan123
  - SPDX-License-Identifier: AGPL-3.0-or-later
-->
# Folder Retention – features in detail

An overview of the app is in the [README](../README.md); settings, `occ`
commands, the safety model and all known limits are in [`ADMIN.md`](ADMIN.md).

Folder Retention (German UI: "Ordner-Aufbewahrung") lets Nextcloud admins
attach a retention period — "delete after 2 weeks", "never delete" — to
folders: personal folders, folders of shared work-space accounts and Team
folders (groupfolders). Subfolders inherit the rule or carry their own
exceptions. A daily background job evaluates every file by its current
location and moves expired files to the **trash bin**.

## Rules on folders

A rule has a period in days, weeks or months, or "never", and applies to the
folder and its subfolders or to this level only. The nearest rule above a file
wins. Two default rules cover everything without a folder rule: one for Team
folders and work-space accounts, one for personal folders.

## Notice before deletion

A rule can **notify the people who worked on its files one day before
deletion**. Recipients are the file's creator and editors, taken from the
activity stream and from the authors of its versions, as far as they can still
see the file; if nobody is found, the owner of a personal folder (work-space
accounts and Team folders have no owner who is a person, so nobody is notified
and the log says "Nobody found to notify").

- Each person gets **at most one Nextcloud notification a day** (email per
  their own notification settings). It names up to five files with their
  folder ("and 7 more"); a click opens the folder with most of the files.
- A file is deleted **at the earliest one day after its notice**, even if it
  was already due when the rule got the option. The preview, Upcoming and the
  deletion date in the Files app show that later date. With a 1-day rule the
  notice comes on the first run, so files stay at least a day after it.
- A file modified (rule counting from modification) or restored after its
  notice gets a new notice before it is deleted.
- The log shows each notice with the names of the people notified. In
  simulation mode nobody is notified; the log names who would have been, and
  a notice from simulation mode never counts once simulation is switched off.

## Work-space accounts

Function accounts whose folders are shared with groups can be marked as
work-space accounts; the general default rule then applies to them instead of
the personal one.

## Reference date

By default a period counts from the moment the file **arrived in Nextcloud**:
its upload time, or — if Nextcloud knows none (for example after
`occ files:scan`) — the moment the app first saw it. The creation date a sync
client sends along is ignored, because a freshly synced old file would
otherwise be due at once. Copies count from when the app first sees them.
Alternatively a rule can count from the last modification. The details are in
[`INSTALL.md`](../INSTALL.md#4-set-up).

## Daily background job

A daily background job moves expired files to the trash bin; the trash bin's
own retention (`trashbin_retention_obligation`) decides when they are gone for
good. How the app makes sure nothing bypasses the trash bin is described under
[Safety model](ADMIN.md#safety-model).

## Admin settings page

A folder tree shows the rule that applies to each folder, a preview lists the
affected files (with the rule each match comes from), and a "Deletions"
section has two tabs:

- **Upcoming** – every file of every area that becomes due within a chosen
  time span, by due day and folder, calculated live from the current rules;
- **Log** – what the runs did, grouped by day and folder, with the number of
  affected files, filters and CSV export.

Accounts are named by their display name everywhere on this page – in the tree
("Personal · Anna Müller", sorted by name), the details, Upcoming, the preview
and the log, also for older log entries – because account IDs of OIDC logins
(e.g. Microsoft Entra ID) are long hex strings. The account ID stays reachable:
as a tooltip, as a selectable "Account ID" line in the details of an account,
and as its own column next to "Account name" in the CSV export. Two accounts
with the same display name get their shortened ID appended (tree, Upcoming, log). An
account without a display name, or one that was deleted, is shown by its ID.
Stored log entries keep the ID; the name is looked up when they are shown.

## Retention tags (optional)

System tags such as "Retention: 2 weeks" on files and folders, so users can see
the period in the file list — in one language of your choice or
language-neutral ("⌛ 2 w"). They are purely informative and do not control
anything.

## Deletion date in the Files app

A badge next to each file that has one ("Oct 29", "in 3 days", "Due") and a
**Deletion** tab in the sidebar with date, rule and reference date. Every
account sees it for the files it can access; it is a forecast from the folder
rules. When the file list gets narrow (sidebar open, tablet, phone), the file
name comes first: the app's retention tag leaves the row, then the badge shows
a short text ("Due", "3 d", "12/27"), and in a narrower list only its clock
icon. In a very narrow list Nextcloud's Modified column gives way
to the name; with the sidebar open (a tablet) the badge leaves the row too,
until the sidebar closes. The full date stays in its tooltip and in the tab.
It can be switched off. How it works:
[`ADMIN.md`](ADMIN.md#deletion-date-in-the-files-app).

## How it differs from "Retention" (files_retention)

Nextcloud's own Retention app deletes files by collaborative tags and Flow
rules. Folder Retention attaches the periods to folders and checks that every
file arrives in the trash bin. Both work; do not let both delete on the same
instance (see [Migration](ADMIN.md#migration)).
