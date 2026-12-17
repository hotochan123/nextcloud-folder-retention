<?php
// Small SQL helper for the integration harness (runs INSIDE the throwaway container).
// Connects to the database named in the instance's config.php: SQLite, PostgreSQL or MySQL/MariaDB.
// Usage: php sql.php "SELECT … WHERE x = ?" [param …]
//        php sql.php --tables '<LIKE pattern>'   names of the tables matching the pattern
//        php sql.php --columns <table>           column names of a table
// Output: one line per result row, columns separated by tabs, NULL as an empty string.
// Write the harness's SQL so it runs on all four: no INSERT OR IGNORE/REPLACE, no sqlite_master,
// numbers inside text expressions as CAST(… AS CHAR(20)). On MySQL/MariaDB "||" concatenates
// (PIPES_AS_CONCAT is set below), as on SQLite and PostgreSQL.
declare(strict_types=1);

$CONFIG = [];
require '/var/www/html/config/config.php';
$type = $CONFIG['dbtype'] ?? 'sqlite3';

// "host" or "host:port"
$host = (string)($CONFIG['dbhost'] ?? 'localhost');
$port = '';
if (preg_match('/^(.*):(\d+)$/', $host, $m)) {
	[$host, $port] = [$m[1], $m[2]];
}
$name = (string)($CONFIG['dbname'] ?? 'nextcloud');
$user = (string)($CONFIG['dbuser'] ?? '');
$pass = (string)($CONFIG['dbpassword'] ?? '');

switch ($type) {
	case 'pgsql':
		$db = new PDO("pgsql:host=$host" . ($port !== '' ? ";port=$port" : '') . ";dbname=$name", $user, $pass);
		break;
	case 'mysql':
		$db = new PDO("mysql:host=$host" . ($port !== '' ? ";port=$port" : '') . ";dbname=$name;charset=utf8mb4", $user, $pass);
		// "||" as string concatenation; without it MySQL reads it as logical OR and returns 0/1
		$db->exec("SET SESSION sql_mode = CONCAT(@@SESSION.sql_mode, ',PIPES_AS_CONCAT')");
		break;
	default:
		$dir = (string)($CONFIG['datadirectory'] ?? '/var/www/html/data');
		$db = new PDO('sqlite:' . (getenv('FRET_DB') ?: "$dir/$name.db"));
		// Nextcloud writes in parallel (job, WebDAV) – better to wait than get "database is locked"
		$db->setAttribute(PDO::ATTR_TIMEOUT, 60);
}
$db->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
// Parameters go in as quoted literals: PostgreSQL then types them by their column
// (an untyped "SELECT ?, ?" feeding an INSERT would otherwise be text into a bigint column)
$db->setAttribute(PDO::ATTR_EMULATE_PREPARES, true);

$args = array_slice($argv, 1);
if (($args[0] ?? '') === '--tables') {
	$query = match ($type) {
		'pgsql' => "SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_name LIKE ? ORDER BY 1",
		'mysql' => "SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name LIKE ? ORDER BY 1",
		default => "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE ? ORDER BY 1",
	};
	$args = [$query, $args[1] ?? '%'];
} elseif (($args[0] ?? '') === '--columns') {
	$query = match ($type) {
		'pgsql' => "SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ? ORDER BY ordinal_position",
		'mysql' => "SELECT column_name FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? ORDER BY ordinal_position",
		default => "SELECT name FROM pragma_table_info(?)",
	};
	$args = [$query, $args[1] ?? ''];
}

$stmt = $db->prepare($args[0] ?? '');
$stmt->execute(array_slice($args, 1));
if ($stmt->columnCount() === 0) {
	exit(0);
}
while (($row = $stmt->fetch(PDO::FETCH_NUM)) !== false) {
	echo implode("\t", array_map(fn ($v) => $v === null ? '' : (string)$v, $row)), "\n";
}
