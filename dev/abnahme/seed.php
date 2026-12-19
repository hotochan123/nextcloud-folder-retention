<?php
// SPDX-FileCopyrightText: 2026 hotochan123
// SPDX-License-Identifier: AGPL-3.0-or-later
//
// The acceptance data set of folder_retention (dev/abnahme/seed.sh), runs INSIDE the Nextcloud container
// as www-data. The plan (folders, files, rules) is fixed in plan() below, so every run builds the same set.
//
//   php seed.php files <areas.json>   create the folders and files on disk (missing ones only), set mtimes
//   php seed.php meta  <areas.json>   after the scans: upload/creation time, "first seen", rules, defaults,
//                                     settings rows; empties the log and adds the one "restored" entry
//   php seed.php log   <areas.json>   after one simulated run: fills the log up to LOG_TARGET entries
//   php seed.php count <areas.json>   one line "<name>: <number>" per figure
//   php seed.php maxid <areas.json>   the highest file id (the app's mark between existing and new files)
//
// areas.json: {"alice": {"uid": "alice"}, "hexA": {"uid": "<32 hex>"}, …, "team1": {"gid": 3}, …}
// SQL runs on SQLite, PostgreSQL and MySQL/MariaDB (connection as dev/it/sql.php): no INSERT OR IGNORE.
declare(strict_types=1);

const DAY = 86400;
const LOG_TARGET = 1250;
const LOG_DAYS = 42;
const DATA = '/var/www/html/data';

[$cmd, $areasFile, $lang] = [$argv[1] ?? '', $argv[2] ?? '', $argv[3] ?? 'en'];
$areas = json_decode((string)@file_get_contents($areasFile), true);
if (!is_array($areas) || preg_match('/^[a-z]{2,3}(_[A-Z]{2,4})?$/', $lang) !== 1) {
	fwrite(STDERR, "seed.php: usage: php seed.php files|meta|log|count|maxid <areas.json> [<content language>]\n");
	exit(2);
}
$now = time();

// ------------------------------------------------------------------ content language

/** Translations of the app in the content language; never silently English for another language. */
$L10N = [];
if ($lang !== 'en') {
	$l10nFile = '/var/www/html/custom_apps/folder_retention/l10n/' . $lang . '.json';
	$L10N = json_decode((string)@file_get_contents($l10nFile), true)['translations'] ?? null;
	if (!is_array($L10N)) {
		fwrite(STDERR, "seed.php: no translations for content language '$lang' ($l10nFile)\n");
		exit(1);
	}
}

/**
 * The app's text in the content language, placeholders filled as Nextcloud's IL10N::t() does (vsprintf, only
 * with arguments; without, the template itself); a text the translation lacks stays English, as in the app.
 */
function tr(string $text, array $args = []): string {
	global $L10N;
	$out = $L10N[$text] ?? $text;
	$out = is_string($out) ? $out : $text;
	return $args === [] ? $out : vsprintf($out, $args);
}

/** Log message of a deletion into the trash bin (Deleter), %1$s the account */
const MSG_DELETED = 'Moved to the trash bin via account %1$s (trash bin/activity name %1$s as the deleting user; folder_retention deleted it)';

// ------------------------------------------------------------------ plan

/** Deterministic pseudo random numbers: the same set on every run and every machine. */
function rnd(): float {
	static $s = 677;
	$s = ($s * 1103515245 + 12345) % 2147483648;
	return $s / 2147483648;
}

/**
 * @return array{folders: list<array{0:string,1:string}>, files: list<array{0:string,1:string,2:float,3:string}>,
 *               rules: list<array{0:string,1:string,2:?int,3:string,4:?string,5:string,6:int}>}
 *   folders: [area, path]; files: [area, path, age in days, kind upload|created|seen]; rules: [area, path,
 *   value, unit, scope, basis, notify]
 */
function plan(): array {
	$folders = [];
	$files = [];
	$rules = [];
	$dir = function (string $area, string $path) use (&$folders): void {
		$parts = explode('/', $path);
		for ($i = 1; $i <= count($parts); $i++) {
			$p = implode('/', array_slice($parts, 0, $i));
			$folders["$area\0$p"] = [$area, $p];
		}
	};
	$names = ['Rechnung', 'Angebot', 'Protokoll Teamsitzung', 'Vertrag', 'Lieferschein', 'Gutschrift', 'Mahnung',
		'Präsentation', 'Notiz', 'Übersicht', 'Kostenschätzung', 'Bestätigung', 'Zeitnachweis', 'Fahrtkosten',
		'Bewerbung', 'Prüfbericht', 'Änderungsantrag', 'Schlussrechnung'];
	$ext = ['pdf', 'docx', 'xlsx', 'txt', 'odt', 'png', 'eml'];
	$n = 0;
	// 2 × $count files in $path, ages between $min and $max days; every 9th "created", every 7th "seen"
	$fill = function (string $area, string $path, int $count, float $min, float $max) use (&$files, &$n, $names, $ext, $dir): void {
		$dir($area, $path);
		for ($i = 0; $i < 2 * $count; $i++) {
			$n++;
			$base = $names[(int)(rnd() * count($names))];
			$name = sprintf('%s %04d.%s', $base, $n, $ext[(int)(rnd() * count($ext))]);
			if ($n % 23 === 0) {
				$name = sprintf('%s zur Abstimmung mit der Geschäftsführung und dem Betriebsrat über die Neuregelung %04d.pdf', $base, $n);
			} elseif ($n % 17 === 0) {
				$name = sprintf('✅ %s %04d – geprüft 👍.pdf', $base, $n);
			}
			$kind = $n % 9 === 0 ? 'created' : ($n % 7 === 0 ? 'seen' : 'upload');
			$files[] = [$area, "$path/$name", round($min + rnd() * ($max - $min), 3), $kind];
		}
	};
	$rule = function (string $area, string $path, ?int $value, string $unit, ?string $scope = 'inherit', string $basis = 'created', int $notify = 0) use (&$rules, $dir): void {
		$dir($area, $path);
		$rules[] = [$area, $path, $value, $unit, $scope, $basis, $notify];
	};

	// alice, personal (personal default: never delete)
	$fill('alice', 'Fällige Dokumente', 30, 0, 60);
	$rule('alice', 'Fällige Dokumente', 30, 'day', 'inherit', 'created', 0);
	$fill('alice', 'Lange Namen 📝', 6, 0, 40);
	foreach ([
		'Protokoll der außerordentlichen Gesellschafterversammlung vom 14. März 2026 – Entwurf mit Anmerkungen der Rechtsabteilung.docx',
		'Übersicht Fördermittel Digitalisierung Kleinunternehmen Baden-Württemberg Stand Dezember 2026 (final, überarbeitet).xlsx',
		'🗂️ Ablageplan für Aufbewahrungsfristen nach HGB und AO – Bitte nicht löschen, wird noch gebraucht!!.pdf',
	] as $i => $long) {
		$files[] = ['alice', "Lange Namen 📝/$long", [3.0, 12.5, 25.0][$i], 'upload'];
	}
	$rule('alice', 'Lange Namen 📝', 2, 'week', 'inherit', 'created', 1);
	$rule('alice', 'Dokumente/Steuer', 3, 'month', 'inherit', 'modified', 1);
	foreach (range(2019, 2024) as $y) {
		$fill('alice', "Dokumente/Steuer/Steuererklärung $y/Belege", 3, 30, 200);
	}
	$rule('alice', 'Dokumente/Steuer/Steuererklärung 2024', null, 'never', 'inherit');
	foreach (range(1, 5) as $d) {
		$fill('alice', "Fotos/Urlaub 2025 🏖️/Tag $d", 2, 100, 400);
	}
	$fill('alice', 'Temp/Downloads', 8, 0, 4);
	$rule('alice', 'Temp/Downloads', 1, 'day', 'here', 'created', 0);
	$dir('alice', 'Temp/Downloads/Entpackt');

	// hexA "Anna Müller": Akten of clients, 4 weeks
	$rule('hexA', 'Akten', 4, 'week', 'inherit', 'created', 0);
	foreach (['Bäckerei Groß', 'Café Überall', 'Kanzlei Öztürk & Partner', 'Schmidt-Löwe GbR', 'Zoë Lefèvre', 'Ärztehaus Süd'] as $c) {
		$fill('hexA', "Akten/Mandanten/$c/Korrespondenz", 3, 0, 60);
	}
	// hexB "Anna Müller" (same display name): one level only, 7 days
	$rule('hexB', 'Projekte/Öffentlich', 7, 'day', 'here', 'created', 1);
	$fill('hexB', 'Projekte/Öffentlich', 8, 0, 20);
	$fill('hexB', 'Projekte/Öffentlich/Ausschreibungen 2026/Unterlagen', 4, 0, 20);
	// hexC "Projektarchiv Vertrieb", a workspace account: the default rule (2 years) applies
	foreach (range(2019, 2026) as $y) {
		$fill('hexC', "Angebote/$y", 4, (2026 - $y) * 365 - 200, (2026 - $y) * 365 + 200);
	}
	$fill('hexC', 'Angebote/2026/Entwürfe', 6, 0, 30);
	$rule('hexC', 'Angebote/2026/Entwürfe', 1, 'week', 'inherit', 'created', 1);
	// hexD "Jürgen Weiß-Öztürk": no rules
	$fill('hexD', 'Notizen/Ideen 💡', 4, 0, 300);

	// team1 "Buchhaltung & Steuern" (default: 2 years)
	$rule('team1', 'Jahresabschlüsse', null, 'never', 'inherit');
	foreach (range(2019, 2026) as $y) {
		foreach (range(1, 4) as $q) {
			$fill('team1', "Jahresabschlüsse/$y/Belege Q$q", 2, max(0, (2026 - $y) * 365 - 100), (2026 - $y) * 365 + 100);
		}
	}
	$rule('team1', 'Jahresabschlüsse/2019', 30, 'day', 'inherit', 'modified', 0);
	$rule('team1', 'Jahresabschlüsse/2020', 1, 'month', 'inherit', 'created', 1);
	$rule('team1', 'Jahresabschlüsse/2026/Belege Q4', 1, 'day', 'here', 'created', 1);
	$fill('team1', 'Jahresabschlüsse/2025/Belege Q1/Kontoauszüge/März', 6, 0, 45);
	$rule('team1', 'Jahresabschlüsse/2025/Belege Q1/Kontoauszüge', 6, 'week', 'inherit', 'created', 0);
	$rule('team1', 'Rechnungen Eingang', 6, 'month', 'inherit', 'created', 1);
	foreach (['Müller & Söhne GmbH', 'Büro-Bedarf Weiß', 'Stadtwerke Lüneburg', 'Telekom', 'Ölhandel Groß', 'Druckerei „Zeilensprung“'] as $s) {
		foreach ([2025, 2026] as $y) {
			$fill('team1', "Rechnungen Eingang/$s/$y", 3, (2026 - $y) * 200, (2026 - $y) * 200 + 200);
		}
	}
	$rule('team1', 'Rechnungen Eingang/Müller & Söhne GmbH', 2, 'week', 'here', 'created', 0);
	$rule('team1', 'Rechnungen Eingang/Telekom/2026', 3, 'week', 'inherit', 'created', 0);

	// team2 "Personalakten 👥"
	$rule('team2', 'Mitarbeitende', null, 'never', 'inherit');
	foreach (['Ahmed Yılmaz', 'Björn Krüger', 'Chloé Martin', 'Dörte Hansen', 'Emil Strauß', 'Fatma Şahin', 'Günther Öhler', 'Hanna Ångström'] as $i => $p) {
		$fill('team2', "Mitarbeitende/$p/Verträge", 1, 200, 2000);
		$fill('team2', "Mitarbeitende/$p/Zeugnisse", 1, 100, 1500);
		$fill('team2', "Mitarbeitende/$p/Krankmeldungen", 4, 0, 60);
		$rule('team2', "Mitarbeitende/$p/Krankmeldungen", 1, 'month', 'inherit', $i % 2 ? 'modified' : 'created', $i % 3 ? 0 : 1);
	}

	// team3 "Projekte 2019–2026": siblings that differ only at the end, a 120-character name, emoji, depth 6
	foreach (range(2019, 2026) as $y) {
		$fill('team3', "Archiv Kundenkorrespondenz Jahrgang $y", 3, 0, 120);
		if ($y % 2 === 0) {
			$rule('team3', "Archiv Kundenkorrespondenz Jahrgang $y", 8, 'week', 'inherit', 'created', $y === 2026 ? 1 : 0);
		}
	}
	$long = 'Gemeinsame Ablage für Ausschreibungen, Angebote und Verträge der Niederlassungen Süd und Nordost – Zuständigkeit: Öztürk';
	while (mb_strlen($long) < 120) {
		$long .= '.';
	}
	$long = mb_substr($long, 0, 120);
	$fill('team3', $long, 5, 0, 50);
	$rule('team3', $long, 45, 'day', 'inherit', 'created', 0);
	$fill('team3', '📁 Ablage', 4, 0, 800);
	$fill('team3', '🗂️ Vorlagen', 3, 300, 900);
	$rule('team3', '🗂️ Vorlagen', null, 'never', 'here');
	$fill('team3', '✅ Erledigt', 6, 600, 900);
	$fill('team3', 'Projekt Ölmühle/Phase 1/Planung/Entwürfe/Alt/Überarbeitet', 5, 0, 30);
	$fill('team3', 'Projekt Ölmühle/Phase 2/Umsetzung', 4, 0, 30);
	$rule('team3', 'Projekt Ölmühle/Phase 1/Planung/Entwürfe', 3, 'day', 'inherit', 'modified', 1);
	$rule('team3', 'Projekt Ölmühle', 2, 'month', 'inherit', 'created', 0);

	return ['folders' => array_values($folders), 'files' => $files, 'rules' => $rules];
}

/** Absolute directory of an area's "files" folder */
function base(array $areas, string $area): string {
	$a = $areas[$area] ?? null;
	if ($a === null) {
		throw new RuntimeException("area $area missing in areas.json");
	}
	return isset($a['gid']) ? DATA . '/__groupfolders/' . (int)$a['gid'] . '/files' : DATA . '/' . $a['uid'] . '/files';
}

/** oc_storages.id of an area */
function storageKey(array $areas, string $area): string {
	$a = $areas[$area];
	return isset($a['gid']) ? 'local::' . DATA . '/__groupfolders/' . (int)$a['gid'] . '/' : 'home::' . $a['uid'];
}

// ------------------------------------------------------------------ database

function db(): array {
	$CONFIG = [];
	require '/var/www/html/config/config.php';
	$type = $CONFIG['dbtype'] ?? 'sqlite3';
	$host = (string)($CONFIG['dbhost'] ?? 'localhost');
	$port = '';
	if (preg_match('/^(.*):(\d+)$/', $host, $m)) {
		[$host, $port] = [$m[1], $m[2]];
	}
	$name = (string)($CONFIG['dbname'] ?? 'nextcloud');
	$user = (string)($CONFIG['dbuser'] ?? '');
	$pass = (string)($CONFIG['dbpassword'] ?? '');
	$prefix = (string)($CONFIG['dbtableprefix'] ?? 'oc_');
	switch ($type) {
		case 'pgsql':
			$pdo = new PDO("pgsql:host=$host" . ($port !== '' ? ";port=$port" : '') . ";dbname=$name", $user, $pass);
			break;
		case 'mysql':
			$pdo = new PDO("mysql:host=$host" . ($port !== '' ? ";port=$port" : '') . ";dbname=$name;charset=utf8mb4", $user, $pass);
			break;
		default:
			$pdo = new PDO('sqlite:' . ($CONFIG['datadirectory'] ?? DATA) . "/$name.db");
			$pdo->setAttribute(PDO::ATTR_TIMEOUT, 60);
	}
	$pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
	$pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_NUM);
	// parameters as quoted literals: PostgreSQL types them by their column ('1' into a boolean)
	$pdo->setAttribute(PDO::ATTR_EMULATE_PREPARES, true);
	return [$pdo, $prefix];
}

function one(PDO $pdo, string $sql, array $args = []): mixed {
	$st = $pdo->prepare($sql);
	$st->execute($args);
	$v = $st->fetchColumn();
	return $v === false ? null : $v;
}

/** @return array<string,int> "area\0path" => fileid of every planned folder and file that the scan found */
function fileIds(PDO $pdo, string $p, array $areas, array $plan): array {
	$ids = [];
	$st = $pdo->prepare("SELECT f.fileid FROM {$p}filecache f JOIN {$p}storages s ON s.numeric_id = f.storage WHERE s.id = ? AND f.path_hash = ?");
	foreach (array_merge($plan['folders'], $plan['files']) as $e) {
		[$area, $path] = $e;
		$st->execute([storageKey($areas, $area), md5("files/$path")]);
		$id = $st->fetchColumn();
		if ($id !== false) {
			$ids["$area\0$path"] = (int)$id;
		}
	}
	return $ids;
}

// ------------------------------------------------------------------ commands

$plan = plan();

if ($cmd === 'files') {
	$made = 0;
	foreach ($plan['folders'] as [$area, $path]) {
		$d = base($areas, $area) . "/$path";
		if (!is_dir($d)) {
			mkdir($d, 0770, true) || throw new RuntimeException("mkdir $d");
			$made++;
		}
	}
	foreach ($plan['files'] as [$area, $path, $age]) {
		$f = base($areas, $area) . "/$path";
		if (!is_file($f)) {
			file_put_contents($f, "folder_retention acceptance data set\n$path\n" . str_repeat('·', 64 + strlen($path) % 400));
			$made++;
		}
		touch($f, $now - (int)($age * DAY));
	}
	echo "created on disk: $made\n";
	exit(0);
}

[$pdo, $p] = db();

if ($cmd === 'meta') {
	$ids = fileIds($pdo, $p, $areas, $plan);
	$missing = count($plan['folders']) + count($plan['files']) - count($ids);
	if ($missing > 0) {
		fwrite(STDERR, "seed.php: $missing planned folders or files are not in the file cache (scan failed?)\n");
		exit(1);
	}
	$pdo->beginTransaction();
	$delExt = $pdo->prepare("DELETE FROM {$p}filecache_extended WHERE fileid = ?");
	$insExt = $pdo->prepare("INSERT INTO {$p}filecache_extended (fileid, upload_time, creation_time) VALUES (?, ?, ?)");
	$delSeen = $pdo->prepare("DELETE FROM {$p}folder_retention_seen WHERE file_id = ?");
	$insSeen = $pdo->prepare("INSERT INTO {$p}folder_retention_seen (file_id, first_seen) VALUES (?, ?)");
	$mtime = $pdo->prepare("UPDATE {$p}filecache SET mtime = ? WHERE fileid = ?");
	foreach ($plan['files'] as [$area, $path, $age, $kind]) {
		$id = $ids["$area\0$path"];
		$ts = $now - (int)($age * DAY);
		$mtime->execute([$ts, $id]);
		$delExt->execute([$id]);
		$delSeen->execute([$id]);
		if ($kind === 'upload') {
			$insExt->execute([$id, $ts, 0]);
		} elseif ($kind === 'created') {
			// stored earlier, created (e.g. copied in by the desktop client) later: the creation time counts
			$insExt->execute([$id, $ts - 10 * DAY, $ts]);
		}
		// "seen": no upload or creation time, only the date the app first saw the file
		$insSeen->execute([$id, $ts]);
	}
	// rules: one per seed folder, written again on every run
	$delRule = $pdo->prepare("DELETE FROM {$p}folder_retention_rules WHERE folder_id = ?");
	foreach ($plan['folders'] as [$area, $path]) {
		$delRule->execute([$ids["$area\0$path"]]);
	}
	$insRule = $pdo->prepare("INSERT INTO {$p}folder_retention_rules (folder_id, target, period_value, period_unit, scope, basis, notify, created_by, created_at, updated_at)
		VALUES (?, NULL, ?, ?, ?, ?, ?, 'admin', ?, ?)");
	foreach ($plan['rules'] as [$area, $path, $value, $unit, $scope, $basis, $notify]) {
		$insRule->execute([$ids["$area\0$path"], $value, $unit, $scope, $basis, $notify ? '1' : '0', $now, $now]);
	}
	// defaults: Team folders and workspace accounts 2 years from the upload, personal folders never
	foreach ([[null, 24, 'month'], ['personal', null, 'never']] as [$target, $value, $unit]) {
		$where = $target === null ? 'target IS NULL' : 'target = ?';
		$args = $target === null ? [] : [$target];
		$pdo->prepare("DELETE FROM {$p}folder_retention_rules WHERE folder_id IS NULL AND $where")->execute($args);
		$pdo->prepare("INSERT INTO {$p}folder_retention_rules (folder_id, target, period_value, period_unit, scope, basis, notify, created_by, created_at, updated_at)
			VALUES (NULL, ?, ?, ?, NULL, 'created', ?, 'admin', ?, ?)")->execute([$target, $value, $unit, '0', $now, $now]);
	}
	// the log starts empty, then one file "restored" after the app deleted it 20 days ago: its period counts
	// from the restore (reference source "restored")
	$pdo->exec("DELETE FROM {$p}folder_retention_log");
	[$area, $path] = ['alice', $plan['files'][0][1]];
	foreach ($plan['files'] as $f) {
		if ($f[0] === 'alice' && str_starts_with($f[1], 'Fällige Dokumente/') && $f[2] > 40) {
			[$area, $path] = $f;
			break;
		}
	}
	$sid = (int)one($pdo, "SELECT numeric_id FROM {$p}storages WHERE id = ?", [storageKey($areas, $area)]);
	$pdo->prepare("INSERT INTO {$p}folder_retention_log (file_id, storage_id, path, rule_label, reference_date, reference_source, deleted_at, mode, status, message, root_key)
		VALUES (?, ?, ?, ?, ?, 'upload', ?, 'real', 'deleted', ?, ?)")->execute([
		$ids["$area\0$path"], $sid, tr('Personal · %s', ['alice']) . '/' . $path, tr('30 days'), $now - 80 * DAY, $now - 20 * DAY,
		tr(MSG_DELETED, ['alice']),
		sprintf('%010d:%012d', $sid, (int)one($pdo, "SELECT fileid FROM {$p}filecache WHERE storage = ? AND path_hash = ?", [$sid, md5('files')])),
	]);
	$pdo->commit();
	echo 'files: ' . count($plan['files']) . ', folders: ' . count($plan['folders']) . ', rules: ' . count($plan['rules']) . "\n";
	exit(0);
}

if ($cmd === 'log') {
	// the entries of the simulated run are the patterns; older days get entries of every status
	$cols = 'file_id, storage_id, path, rule_id, rule_folder_id, rule_label, reference_date, reference_source, deleted_at, mode, status, message, root_key';
	$base = $pdo->query("SELECT $cols FROM {$p}folder_retention_log WHERE mode = 'simulation' ORDER BY id")->fetchAll();
	if (count($base) < 50) {
		fwrite(STDERR, 'seed.php: the simulated run logged only ' . count($base) . " entries\n");
		exit(1);
	}
	$have = (int)one($pdo, "SELECT COUNT(*) FROM {$p}folder_retention_log");
	// [mode, status, message source text (null = the simulated run's own), its argument ("%s" = the account)]
	$kinds = [
		['real', 'deleted', MSG_DELETED, '%s'],
		['simulation', 'would_delete', null, ''],
		['real', 'deleted', MSG_DELETED, '%s'],
		['real', 'notified', 'Notified: %s', '%s'],
		['simulation', 'would_notify', 'Would notify: %s', '%s'],
		['real', 'deleted', MSG_DELETED, '%s'],
		// the argument is Nextcloud's own lock message, which core keeps in English
		['real', 'skipped_locked', 'File is locked: %s', '"%s" is locked, existing lock on file: exclusive'],
		['simulation', 'would_delete', null, ''],
		['real', 'skipped_changed', 'File was modified since it was evaluated', ''],
		['real', 'deleted', MSG_DELETED, '%s'],
		['real', 'error', 'Account %s may not delete the file (missing delete permission, e.g. group permissions or ACL)', '%s'],
		['real', 'deleted', MSG_DELETED, '%s'],
	];
	// "Personal · <uid>/…" in the content language: the account of a personal area's path
	$personal = '/^' . str_replace('%s', '([^\/]+)', preg_quote(tr('Personal · %s'), '/')) . '\//u';
	$ins = $pdo->prepare("INSERT INTO {$p}folder_retention_log ($cols) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
	$pdo->beginTransaction();
	for ($i = 0; $have + $i < LOG_TARGET; $i++) {
		$b = $base[$i % count($base)];
		[$mode, $status, $msg, $arg] = $kinds[$i % count($kinds)];
		if ($i === 500) {
			[$mode, $status, $msg, $arg] = ['real', 'deleted_final', 'File is gone but did not arrive in the trash bin (account %s) – Nextcloud deleted it permanently', '%s'];
		}
		$day = 1 + $i % LOG_DAYS;
		$at = $now - $day * DAY - (int)(rnd() * 20000);
		$who = preg_match($personal, (string)$b[2], $m) ? $m[1] : 'alice';
		// real deletions name files that are gone: an id no file has, so no seed file counts as "restored"
		$fileId = $mode === 'real' ? 900000000 + $i : (int)$b[0];
		$text = $msg === null ? $b[11] : tr($msg, $arg === '' ? [] : [sprintf($arg, $who)]);
		$ins->execute([$fileId, $b[1], $b[2], $b[3], $b[4], $b[5], min((int)$b[6], $at), $b[7], $at, $mode, $status,
			mb_substr((string)$text, 0, 1000), $b[12]]);
	}
	$pdo->commit();
	echo 'log entries: ' . one($pdo, "SELECT COUNT(*) FROM {$p}folder_retention_log") . "\n";
	exit(0);
}

if ($cmd === 'maxid') {
	echo (int)one($pdo, "SELECT MAX(fileid) FROM {$p}filecache"), "\n";
	exit(0);
}

if ($cmd === 'count') {
	$ids = fileIds($pdo, $p, $areas, $plan);
	$depth = 0;
	foreach ($plan['folders'] as [$area, $path]) {
		$depth = max($depth, substr_count($path, '/') + 1);
	}
	$longest = 0;
	foreach ($plan['folders'] as [$area, $path]) {
		$longest = max($longest, mb_strlen(basename($path)));
	}
	$folders = count(array_filter($plan['folders'], fn ($f) => isset($ids["$f[0]\0$f[1]"])));
	$files = count(array_filter($plan['files'], fn ($f) => isset($ids["$f[0]\0$f[1]"])));
	echo "Ordner: $folders\nTiefe: $depth\nlängster Ordnername (Zeichen): $longest\nDateien: $files\n";
	echo 'Ordnerregeln: ' . one($pdo, "SELECT COUNT(*) FROM {$p}folder_retention_rules WHERE folder_id IS NOT NULL") . "\n";
	echo 'Log-Einträge: ' . one($pdo, "SELECT COUNT(*) FROM {$p}folder_retention_log") . "\n";
	exit(0);
}

fwrite(STDERR, "seed.php: unknown command '$cmd'\n");
exit(2);
