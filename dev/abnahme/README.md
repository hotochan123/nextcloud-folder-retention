# Acceptance data set (dev/abnahme)

A data set as on a real server, for the acceptance run before every release (nc-factory,
`factory/RULES.md` "Acceptance run before every release"). It goes into a **running** dev stack of the
nc-factory and starts or stops nothing itself.

```bash
<nc-factory>/factory/devstack.sh up frta 18624 folder_retention=.   # any database (NCF_DB)
dev/abnahme/seed.sh frta                                             # ≈ 20 seconds, figures at the end
```

`factory.json` names it for the acceptance agent: `abnahme.seed` (`["dev/abnahme/seed.sh", "{ns}"]`) and
`abnahme.pages`, every page a user can open (admin page; the Files app as alice in her own folder, in a
Team folder and in a folder with long names). Log in as `admin` or `alice`, passwords from
`factory/devstack.sh env <ns>`.

## What it builds

The plan is fixed in `seed.php` (`plan()`, deterministic), so every run builds the same set:

- **Accounts:** alice (personal tree) and four accounts with 32-digit hex IDs as OIDC/Entra logins
  create them, two of them with the display name "Anna Müller", "Projektarchiv Vertrieb" as a workspace
  account, "Jürgen Weiß-Öztürk"; group `abnahme-team` with alice.
- **Team folders** (groupfolders from the cache of `dev/lib/groupfolders.sh`): "Buchhaltung & Steuern",
  "Personalakten 👥", "Projekte 2019–2026".
- **Tree:** about 170 folders, up to 6 levels, German names with umlauts and ß, emoji, a 120-character
  name, siblings that differ only at the end ("Archiv Kundenkorrespondenz Jahrgang 2019 … 2026").
- **Rules:** default 2 years for Team folders and workspace accounts, personal default never; 33 folder
  rules on levels 1 to 4: inherited and this level only, from the upload and from the last
  modification, days, weeks, months and never, a 1-day rule, notify on and off.
- **Files:** about 700, every reference date the app knows (upload, creation, last modification,
  "first seen", restored after a deletion), long names and emoji; 500+ due within 30 days (Upcoming).
- **Log:** one simulated run, then 1250 entries over six weeks of every status (deleted, would delete,
  notified, would notify, locked, changed, error, deleted permanently).
- **Language:** a German server (default language `de`, locale `de_DE`, Europe/Berlin). The app's content
  language (`tag_language`) is set to `de` too, and the tag sync runs after it: tags read "Aufbewahrung: 30 Tage",
  and the log texts the seed writes itself (messages, "Persönlich · <account>") come from the app's `l10n/de.json`,
  as the app stores them. A stack tagged in another language before loses those tags on the next run; the
  figures end with "Tags: <n>, englisch: 0".

Simulation mode stays on. The app counts every seed file as an existing file (its mark between existing
and new files is set to the highest file id).

## Idempotent

A second run creates no account, Team folder, folder or file twice, writes the rules, defaults,
reference dates and settings again, empties the log and builds it anew, and ends with the same figures.
The log of the stack is replaced on every run: use the seed on a stack meant for the acceptance run.

Exit codes: 0 done, 1 a step failed (with its message), 2 no such stack or bad arguments.
