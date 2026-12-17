<?php

declare(strict_types=1);

namespace OCA\FolderRetention\Tests\Unit\Controller;

use OCA\FolderRetention\Controller\ApiController;
use OCA\FolderRetention\Db\LogEntry;
use OCA\FolderRetention\Db\LogMapper;
use OCA\FolderRetention\Service\AccountNames;
use OCA\FolderRetention\Service\ContentLanguage;
use OCA\FolderRetention\Service\LogSummary;
use OCA\FolderRetention\Service\RetentionRunner;
use OCA\FolderRetention\Service\RootProvider;
use OCA\FolderRetention\Service\RuleService;
use OCA\FolderRetention\Service\Settings;
use OCA\FolderRetention\Service\TagService;
use OCA\FolderRetention\Service\TreeService;
use OCA\FolderRetention\Tests\Unit\FakeL10N;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\IOutput;
use OCP\BackgroundJob\IJobList;
use OCP\IRequest;
use OCP\IUser;
use OCP\IUserManager;
use OCP\IUserSession;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\TestCase;

/**
 * Log endpoints: bounds for limit/offset/time range and which filters reach the mapper.
 */
class ApiControllerLogTest extends TestCase {
	private LogMapper&MockObject $mapper;
	private LogSummary&MockObject $summary;
	private Settings&MockObject $settings;
	/** @var array<string, string> existing accounts: uid → display name */
	private array $users = [];

	private function controller(): ApiController {
		$this->mapper = $this->createMock(LogMapper::class);
		$this->summary = $this->createMock(LogSummary::class);
		$this->settings = $settings = $this->createMock(Settings::class);
		$settings->method('timezone')->willReturn(new \DateTimeZone('UTC'));
		$userManager = $this->createMock(IUserManager::class);
		$userManager->method('get')->willReturnCallback(function (string $uid) {
			if (!isset($this->users[$uid])) {
				return null;
			}
			$user = $this->createMock(IUser::class);
			$user->method('getDisplayName')->willReturn($this->users[$uid]);
			return $user;
		});
		$userManager->method('searchDisplayName')->willReturnCallback(function (string $pattern) {
			$out = [];
			foreach ($this->users as $name) {
				if (mb_stripos($name, $pattern) !== false) {
					$user = $this->createMock(IUser::class);
					$user->method('getDisplayName')->willReturn($name);
					$out[] = $user;
				}
			}
			return $out;
		});
		$language = $this->createMock(ContentLanguage::class);
		$language->method('storedLanguages')->willReturn(['de' => FakeL10N::de(), 'en' => FakeL10N::en()]);
		return new ApiController(
			$this->createMock(IRequest::class),
			$this->createMock(RuleService::class),
			$this->createMock(TreeService::class),
			$this->createMock(RootProvider::class),
			$this->createMock(RetentionRunner::class),
			$this->mapper,
			$this->summary,
			$settings,
			$this->createMock(IUserSession::class),
			$this->createMock(TagService::class),
			$this->createMock(IJobList::class),
			$userManager,
			FakeL10N::de(),
			$language,
			new AccountNames($userManager, $language),
		);
	}

	public function testLogPassesFolderOnlyWhenGiven(): void {
		$c = $this->controller();
		$seen = [];
		$this->mapper->method('findPage')->willReturnCallback(function (int $limit, int $offset, array $filter) use (&$seen) {
			$seen[] = [$limit, $offset, $filter];
			return [];
		});
		$c->log(9999, -5);
		$c->log(50, 0, null, null, null, null, null, '');
		$c->log(50, 0, 'bogus', 'deleted_final', '  ', -1, 0, str_repeat('ä', 5000));

		$this->assertSame(500, $seen[0][0], 'limit capped');
		$this->assertSame(0, $seen[0][1], 'negative offset becomes 0');
		$this->assertArrayNotHasKey('folder', $seen[0][2], 'no folder parameter = all folders');
		$this->assertSame('', $seen[1][2]['folder'], 'folder= means paths without a folder');
		$this->assertSame(['mode' => null, 'status' => null, 'search' => null, 'from' => null, 'to' => null], array_diff_key($seen[2][2], ['folder' => 1]), 'unknown values are dropped, not passed through');
		$this->assertSame(4000, mb_strlen($seen[2][2]['folder']));
	}

	public function testRootOnlyWithFolderAndWellFormed(): void {
		$c = $this->controller();
		$seen = [];
		$this->mapper->method('findPage')->willReturnCallback(function (int $limit, int $offset, array $filter) use (&$seen) {
			$seen[] = $filter;
			return [];
		});
		$c->log(50, 0, null, null, null, null, null, 'Archive', '0000000001:000000000100');
		$c->log(50, 0, null, null, null, null, null, 'Archive', '');
		$c->log(50, 0, null, null, null, null, null, 'Archive', "1' OR 1=1");
		$c->log(50, 0, null, null, null, null, null, null, '0000000001:000000000100');

		$this->assertSame('0000000001:000000000100', $seen[0]['root']);
		$this->assertSame('', $seen[1]['root'], 'root= means older entries without a key');
		$this->assertArrayNotHasKey('root', $seen[2], 'malformed key ignored');
		$this->assertArrayNotHasKey('root', $seen[3], 'root without folder ignored');
	}

	public function testExportStreamsCsvInBlocks(): void {
		$c = $this->controller();
		$entries = [];
		for ($i = 1; $i <= 501; $i++) {
			$e = new LogEntry();
			$e->setDeletedAt(1_800_000_000);
			$e->setMode('real');
			$e->setStatus('deleted');
			$e->setPath($i === 1 ? '=HYPERLINK("x")' : "Team/f$i.txt");
			$e->setRuleLabel('1 Tag');
			$e->setReferenceDate(1_700_000_000);
			$e->setReferenceSource('upload');
			$e->setFileId($i);
			$entries[] = $e;
		}
		$this->mapper->method('iterate')->willReturnCallback(function () use ($entries) {
			yield from $entries;
		});

		$response = $c->exportLog();
		$output = new class implements IOutput {
			/** @var list<string> */
			public array $blocks = [];
			public function setOutput($out) {
				$this->blocks[] = $out;
			}
			public function setReadfile($path) {
			}
			public function setHeader($header) {
			}
			public function getHttpResponseCode() {
				return 200;
			}
			public function setHttpResponseCode($code) {
			}
			public function setCookie($name, $value, $expire, $path, $domain, $secure, $httpOnly, $sameSite = 'Lax') {
			}
		};
		$response->callback($output);

		$this->assertCount(2, $output->blocks, 'one block per 500 rows, then the rest');
		$csv = implode('', $output->blocks);
		$this->assertStringStartsWith("\xEF\xBB\xBF", $csv);
		$this->assertSame(502, substr_count($csv, "\n"), 'header + 501 rows');
		$this->assertStringContainsString("\"'=HYPERLINK(\"\"x\"\")\"", $csv, 'formula defused');
	}

	public function testDaysBoundsLimit(): void {
		$c = $this->controller();
		$calls = [];
		$this->summary->method('days')->willReturnCallback(function (array $filter, int $limit, int $offset) use (&$calls) {
			$calls[] = [$limit, $offset, $filter];
			return ['days' => [], 'total' => 0];
		});
		$c->logDays(0, -1);
		$c->logDays(1000, 3, null, 'skipped', 'x', 10, 20);
		$this->assertSame([1, 0], array_slice($calls[0], 0, 2));
		$this->assertSame([100, 3], array_slice($calls[1], 0, 2));
		$this->assertSame(['mode' => null, 'status' => 'skipped', 'search' => 'x', 'from' => 10, 'to' => 20], $calls[1][2]);
	}

	public function testFoldersNeedABoundedTimeRange(): void {
		$c = $this->controller();
		$this->summary->expects($this->once())->method('folders')
			->with(['mode' => null, 'status' => null, 'search' => null, 'from' => 1000, 'to' => 1000 + 86399])
			->willReturn([]);
		foreach ([[null, null], [1000, null], [null, 1000], [2000, 1000], [0, 10], [1000, 1000 + 32 * 86400]] as [$from, $to]) {
			$r = $c->logFolders(null, null, null, $from, $to);
			$this->assertSame(Http::STATUS_BAD_REQUEST, $r->getStatus(), "from=$from to=$to");
		}
		$this->assertSame(Http::STATUS_OK, $c->logFolders(null, null, null, 1000, 1000 + 86399)->getStatus());
	}

	private const HEX = 'a3f9e1b2c4d5e6f708192a3b4c5d6e7f';

	private function entry(string $path, ?string $message, string $status = 'deleted'): LogEntry {
		$e = new LogEntry();
		$e->setFileId(7);
		$e->setDeletedAt(1_800_000_000);
		$e->setMode('real');
		$e->setStatus($status);
		$e->setPath($path);
		$e->setMessage($message);
		$e->setReferenceDate(1_700_000_000);
		$e->setReferenceSource('upload');
		return $e;
	}

	/** AK6: the account of a stored "via account" message with its current name; deleted → name null; stored row unchanged */
	public function testLogEntriesNameTheirAccountWithoutChangingTheRow(): void {
		$this->users = [self::HEX => 'Anna Müller'];
		$c = $this->controller();
		$via = FakeL10N::de()->t('Moved to the trash bin via account %1$s (trash bin/activity name %1$s as the deleting user; folder_retention deleted it)', [self::HEX]);
		$own = $this->entry('Persönlich · ' . self::HEX . '/Docs/a.pdf', $via);
		$team = $this->entry('Team/b.pdf', null, 'would_delete');
		$gone = $this->entry('Persönlich · weg/c.pdf', 'In den Papierkorb verschoben über Konto weg (Papierkorb/Aktivität nennen weg als Löschenden; gelöscht hat folder_retention)');
		$this->mapper->method('findPage')->willReturn([$own, $team, $gone]);
		$this->mapper->method('count')->willReturn(3);
		$this->mapper->expects($this->never())->method('update');
		$this->mapper->expects($this->never())->method('insert');

		$data = $c->log()->getData()['entries'];

		$this->assertSame(['id' => self::HEX, 'name' => 'Anna Müller', 'label' => 'Anna Müller'], $data[0]['account']);
		$this->assertSame('Persönlich · Anna Müller/Docs/a.pdf', $data[0]['displayPath']);
		$this->assertSame('Persönlich · ' . self::HEX . '/Docs/a.pdf', $data[0]['path'], 'stored path stays');
		$this->assertSame($via, $data[0]['message'], 'stored message stays');
		$this->assertNull($data[1]['account']);
		$this->assertSame('Team/b.pdf', $data[1]['displayPath']);
		$this->assertSame(['id' => 'weg', 'name' => null, 'label' => null], $data[2]['account'], 'deleted account: its ID, no name');
		$this->assertSame('Persönlich · weg/c.pdf', $data[2]['displayPath']);
		// the entities themselves were not touched (nothing to write back)
		$this->assertSame('Persönlich · ' . self::HEX . '/Docs/a.pdf', $own->getPath());
		$this->assertSame($via, $own->getMessage());
	}

	/** AK7: folder groups carry the shown folder and the account; filter key "folder" stays */
	public function testFolderGroupsShowTheAccountName(): void {
		$this->users = [self::HEX => 'Anna Müller'];
		$c = $this->controller();
		$this->summary->method('folders')->willReturn([
			['folder' => 'Persönlich · ' . self::HEX . '/Docs', 'root' => 'k', 'superseded' => false, 'total' => 1, 'counts' => []],
			['folder' => 'Team', 'root' => 'k2', 'superseded' => false, 'total' => 1, 'counts' => []],
		]);
		$folders = $c->logFolders(null, null, null, 1000, 2000)->getData()['folders'];
		$this->assertSame('Persönlich · Anna Müller/Docs', $folders[0]['displayFolder']);
		$this->assertSame(self::HEX, $folders[0]['accountId']);
		$this->assertSame('Persönlich · ' . self::HEX . '/Docs', $folders[0]['folder']);
		$this->assertSame('Team', $folders[1]['displayFolder']);
		$this->assertNull($folders[1]['accountId']);
	}

	/** AK8: account name and ID as their own columns after "Message"; formula defused */
	public function testCsvHasAccountColumns(): void {
		$this->users = [self::HEX => 'Anna Müller', 'evil' => '=SUMME(1)'];
		$c = $this->controller();
		$via = fn (string $uid) => FakeL10N::de()->t('Moved to the trash bin via account %1$s (trash bin/activity name %1$s as the deleting user; folder_retention deleted it)', [$uid]);
		$entries = [
			$this->entry('Persönlich · ' . self::HEX . '/a.pdf', $via(self::HEX)),
			$this->entry('Persönlich · weg/b.pdf', $via('weg')),
			$this->entry('Team/c.pdf', null, 'would_delete'),
			$this->entry('Persönlich · evil/d.pdf', $via('evil')),
		];
		$this->mapper->method('iterate')->willReturnCallback(function () use ($entries) {
			yield from $entries;
		});
		$csv = $this->csv($c);
		$rows = array_map(fn ($line) => str_getcsv($line, ';', '"', ''), array_values(array_filter(explode("\n", substr($csv, 3)))));
		$this->assertSame(['Meldung', 'Kontoname', 'Konto-ID', 'Datei-ID'], array_slice($rows[0], 8, 4));
		$this->assertSame(['Anna Müller', self::HEX], array_slice($rows[1], 9, 2));
		$this->assertSame(['weg', 'weg'], array_slice($rows[2], 9, 2), 'deleted account: its ID in both');
		$this->assertSame(['', ''], array_slice($rows[3], 9, 2), 'no account');
		$this->assertSame("'=SUMME(1)", $rows[4][9], 'display name formula defused');
		$this->assertSame('Persönlich · ' . self::HEX . '/a.pdf', $rows[1][3], 'File column keeps the stored path');
	}

	/** AK10: lock labels of personal areas show the name */
	public function testBlockedRootsShowTheAccountName(): void {
		$this->users = [self::HEX => 'Anna Müller'];
		$c = $this->controller();
		$this->settings->method('blockedRoots')->willReturn([
			'1:2' => ['label' => 'Persönlich · ' . self::HEX, 'reason' => 'x', 'at' => 5],
			'3:4' => ['label' => 'Team', 'reason' => 'y', 'at' => 6],
		]);
		$blocked = $c->getSettings()->getData()['blockedRoots'];
		$this->assertSame('Persönlich · Anna Müller', $blocked[0]['displayLabel']);
		$this->assertSame('Persönlich · ' . self::HEX, $blocked[0]['label'], 'stored label stays (unblock key and text)');
		$this->assertSame('Team', $blocked[1]['displayLabel']);
	}

	private function csv(ApiController $c): string {
		$output = new class implements IOutput {
			public string $body = '';
			public function setOutput($out) {
				$this->body .= $out;
			}
			public function setReadfile($path) {
			}
			public function setHeader($header) {
			}
			public function getHttpResponseCode() {
				return 200;
			}
			public function setHttpResponseCode($code) {
			}
			public function setCookie($name, $value, $expire, $path, $domain, $secure, $httpOnly, $sameSite = 'Lax') {
			}
		};
		$c->exportLog()->callback($output);
		return $output->body;
	}

	/** Round 1 (user test): log folder groups of two accounts with the same name differ by the shortened ID */
	public function testFolderGroupsTellTwinsApart(): void {
		$twin = 'b77c04d1aa99ffee0011223344556677';
		$this->users = [self::HEX => 'Anna Müller', $twin => 'Anna Müller'];
		$c = $this->controller();
		$this->summary->method('folders')->willReturn([
			['folder' => 'Persönlich · ' . self::HEX . '/Akten', 'root' => 'k', 'superseded' => false, 'total' => 1, 'counts' => []],
			['folder' => 'Persönlich · ' . $twin . '/Akten', 'root' => 'k2', 'superseded' => false, 'total' => 1, 'counts' => []],
		]);
		$folders = $c->logFolders(null, null, null, 1000, 2000)->getData()['folders'];
		$this->assertSame('Persönlich · Anna Müller (a3f9e1b2…)/Akten', $folders[0]['displayFolder']);
		$this->assertSame('Persönlich · Anna Müller (b77c04d1…)/Akten', $folders[1]['displayFolder']);
	}
}
