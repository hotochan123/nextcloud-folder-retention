<?php

declare(strict_types=1);

namespace OCA\FolderRetention\Tests\Unit\Service;

use DateTimeZone;
use OCA\FolderRetention\Db\LogEntry;
use OCA\FolderRetention\Model\Decision;
use OCA\FolderRetention\Model\FileRow;
use OCA\FolderRetention\Model\Period;
use OCA\FolderRetention\Model\PeriodUnit;
use OCA\FolderRetention\Model\ReferenceDate;
use OCA\FolderRetention\Model\Resolution;
use OCA\FolderRetention\Model\RetentionRoot;
use OCA\FolderRetention\Model\RetentionRule;
use OCA\FolderRetention\Service\ContentLanguage;
use OCA\FolderRetention\Service\DeletionNotices;
use OCA\FolderRetention\Service\NoticeRecipients;
use OCA\FolderRetention\Service\Settings;
use OCA\FolderRetention\Tests\Unit\FakeL10N;
use OCP\App\IAppManager;
use OCP\IConfig;
use OCP\Notification\IManager;
use OCP\Notification\INotification;
use PHPUnit\Framework\TestCase;
use Psr\Log\NullLogger;

/**
 * AK3, AK6, AK7: one notification per person and day naming up to five files, the log text,
 * simulation, and a failed send that leaves the file un-noticed.
 */
class DeletionNoticesTest extends TestCase {
	/** 2026-12-17 10:00 Berlin */
	private const NOW = 1_797_498_000;

	/** @var array<int, list<array{uid: string, name: string, dir: string, folderId: int, file: string}>> fileid → recipients */
	private array $recipients = [];
	/** @var array<string, string> uid → preference "notice" */
	private array $prefs = [];
	/** @var array<string, array<string, mixed>> "uid|day" → visible notification (subject + message parameters) */
	private array $visible = [];
	/** @var list<string> uids whose sending throws */
	private array $failing = [];
	private bool $appOn = true;
	/** @var \WeakMap<INotification, \ArrayObject> what was set on each notification */
	private \WeakMap $data;

	private function notices(): DeletionNotices {
		$this->data = new \WeakMap();
		$recipients = $this->createMock(NoticeRecipients::class);
		$recipients->method('forFile')->willReturnCallback(fn (RetentionRoot $r, FileRow $f) => $this->recipients[$f->fileId] ?? []);

		$manager = $this->createMock(IManager::class);
		$manager->method('createNotification')->willReturnCallback(function () {
			$n = $this->createMock(INotification::class);
			$data = new \ArrayObject();
			foreach (['setApp' => 'app', 'setUser' => 'user', 'setDateTime' => 'time'] as $method => $key) {
				$n->method($method)->willReturnCallback(function ($v) use ($n, $data, $key) {
					$data[$key] = $v;
					return $n;
				});
			}
			$n->method('setObject')->willReturnCallback(function ($type, $id) use ($n, $data) {
				$data['object'] = [$type, $id];
				return $n;
			});
			$n->method('setSubject')->willReturnCallback(function ($s, $p) use ($n, $data) {
				$data['subject'] = $p;
				return $n;
			});
			$n->method('setMessage')->willReturnCallback(function ($s, $p) use ($n, $data) {
				$data['message'] = $p;
				return $n;
			});
			$n->method('getUser')->willReturnCallback(fn () => $data['user']);
			$n->method('getObjectId')->willReturnCallback(fn () => $data['object'][1]);
			$this->data[$n] = $data;
			return $n;
		});
		$manager->method('markProcessed')->willReturnCallback(function ($n) {
			unset($this->visible[$this->data[$n]['user'] . '|' . $this->data[$n]['object'][1]]);
		});
		$manager->method('notify')->willReturnCallback(function ($n) {
			if (in_array($this->data[$n]['user'], $this->failing, true)) {
				throw new \RuntimeException('push gateway down');
			}
			$this->visible[$this->data[$n]['user'] . '|' . $this->data[$n]['object'][1]] = ['subject' => $this->data[$n]['subject'], 'message' => $this->data[$n]['message']];
		});

		$config = $this->createMock(IConfig::class);
		$config->method('getUserValue')->willReturnCallback(fn ($uid, $app, $key, $default = '') => $this->prefs[$uid] ?? $default);
		$config->method('setUserValue')->willReturnCallback(function ($uid, $app, $key, $value) {
			$this->prefs[$uid] = $value;
		});

		$apps = $this->createMock(IAppManager::class);
		$apps->method('isEnabledForAnyone')->willReturnCallback(fn () => $this->appOn);

		$settings = $this->createMock(Settings::class);
		$settings->method('timezone')->willReturn(new DateTimeZone('Europe/Berlin'));
		$language = $this->createMock(ContentLanguage::class);
		$language->method('l10n')->willReturn(FakeL10N::de());

		return new DeletionNotices($recipients, $manager, $config, $apps, $settings, $language, new NullLogger());
	}

	private function root(): RetentionRoot {
		return new RetentionRoot(RetentionRoot::KIND_TEAM, 1, 10, '__groupfolders/1', 'Projekte', ['anna', 'bob']);
	}

	private function decision(int $fileId): Decision {
		$rule = new RetentionRule(4, 10, Period::of(1, PeriodUnit::Week), \OCA\FolderRetention\Model\Scope::Inherit, notify: true);
		return new Decision(new FileRow($fileId, 1, 10, "__groupfolders/1/f$fileId.pdf", 1, null, 1), new Resolution($rule, 10),
			new ReferenceDate(1, 'upload'), self::NOW + 86400, ruleExpiresAt: self::NOW - 3600, noticeDue: true);
	}

	private function person(string $uid, string $name, string $dir, int $folderId, int $fileId): array {
		return ['uid' => $uid, 'name' => $name, 'dir' => $dir, 'folderId' => $folderId, 'file' => "f$fileId.pdf"];
	}

	public function testOneNotificationPerPersonAndDayAcrossRuns(): void {
		// run 1: three files for bob (two in Projekte/A, one in B); run 2 the same day: four more in B
		foreach ([1 => [100, '/Projekte/A'], 2 => [100, '/Projekte/A'], 3 => [200, '/Projekte/B']] as $id => [$folder, $dir]) {
			$this->recipients[$id] = [$this->person('bob', 'Bob', $dir, $folder, $id)];
		}
		$notices = $this->notices();
		foreach ([1, 2, 3] as $id) {
			$notices->add($this->root(), $this->decision($id), false);
		}
		$logged = $notices->flush(self::NOW);
		$this->assertCount(3, $logged);
		$this->assertSame([LogEntry::MODE_REAL, 'Benachrichtigt: Bob'], [$logged[0][2], $logged[0][3]]);

		foreach ([4, 5, 6, 7] as $id) {
			$this->recipients[$id] = [$this->person('bob', 'Bob', '/Projekte/B', 200, $id)];
			$notices->add($this->root(), $this->decision($id), false);
		}
		$notices->flush(self::NOW + 1800);

		$this->assertSame(['bob|2026-12-17'], array_keys($this->visible), 'one notification for the day');
		$n = $this->visible['bob|2026-12-17'];
		$this->assertSame(7, $n['subject']['count']);
		$this->assertSame(self::NOW + 86400, $n['subject']['from'], 'the earliest deletion of the day');
		$this->assertSame([['f1.pdf', '/Projekte/A'], ['f2.pdf', '/Projekte/A'], ['f3.pdf', '/Projekte/B'], ['f4.pdf', '/Projekte/B'], ['f5.pdf', '/Projekte/B']], $n['message']['files']);
		$this->assertSame(2, $n['message']['more']);
		$this->assertSame(200, $n['message']['folderId'], 'the folder with most of the files');

		// the next day: a new notification, yesterday's stays
		$this->recipients[8] = [$this->person('bob', 'Bob', '/Projekte/A', 100, 8)];
		$notices->add($this->root(), $this->decision(8), false);
		$notices->flush(self::NOW + 86400);
		$this->assertSame(1, $this->visible['bob|2026-12-18']['subject']['count']);
		$this->assertArrayHasKey('bob|2026-12-17', $this->visible);
	}

	public function testSeveralPeopleAndNobody(): void {
		$this->recipients[1] = [$this->person('anna', 'Anna', '/A', 1, 1), $this->person('bob', 'Bob', '/B', 2, 1)];
		$notices = $this->notices();
		$notices->add($this->root(), $this->decision(1), false);
		$notices->add($this->root(), $this->decision(2), false);
		$logged = $notices->flush(self::NOW);
		$this->assertSame('Benachrichtigt: Anna, Bob', $logged[0][3]);
		$this->assertSame('Niemand zum Benachrichtigen gefunden', $logged[1][3], 'logged: the file waits a day all the same');
		$this->assertSame(['anna|2026-12-17', 'bob|2026-12-17'], array_keys($this->visible));
	}

	public function testManyNamesAreCut(): void {
		$this->recipients[1] = array_map(fn ($i) => $this->person("u$i", "U$i", '/', 1, 1), range(1, 13));
		$notices = $this->notices();
		$notices->add($this->root(), $this->decision(1), false);
		$this->assertSame('Benachrichtigt: U1, U2, U3, U4, U5, U6, U7, U8, U9, U10 und 3 weitere', $notices->flush(self::NOW)[0][3]);
	}

	public function testSimulationNotifiesNobodyAndNamesWhoWouldHaveBeen(): void {
		$this->recipients[1] = [$this->person('bob', 'Bob', '/B', 2, 1)];
		$notices = $this->notices();
		$notices->add($this->root(), $this->decision(1), true);
		$notices->add($this->root(), $this->decision(2), true);
		$logged = $notices->flush(self::NOW);
		$this->assertSame([], $this->visible);
		$this->assertSame([], $this->prefs);
		$this->assertSame([LogEntry::MODE_SIMULATION, 'Würde benachrichtigen: Bob'], [$logged[0][2], $logged[0][3]]);
		$this->assertSame([LogEntry::MODE_SIMULATION, 'Niemand zum Benachrichtigen gefunden'], [$logged[1][2], $logged[1][3]]);
	}

	public function testFailedSendLeavesTheFileUnnoticedUnlessSomeoneElseGotIt(): void {
		$this->failing = ['bob'];
		$this->recipients[1] = [$this->person('bob', 'Bob', '/B', 2, 1)];
		$this->recipients[2] = [$this->person('anna', 'Anna', '/A', 1, 2), $this->person('bob', 'Bob', '/B', 2, 2)];
		$notices = $this->notices();
		$notices->add($this->root(), $this->decision(1), false);
		$notices->add($this->root(), $this->decision(2), false);
		$logged = $notices->flush(self::NOW);
		$this->assertCount(1, $logged, 'file 1 reached nobody: no entry, so no deletion');
		$this->assertSame(2, $logged[0][1]->file->fileId);
		$this->assertSame('Benachrichtigt: Anna', $logged[0][3]);
	}

	public function testNotificationsAppOffIsLogged(): void {
		$this->appOn = false;
		$this->recipients[1] = [$this->person('bob', 'Bob', '/B', 2, 1)];
		$notices = $this->notices();
		$notices->add($this->root(), $this->decision(1), false);
		$logged = $notices->flush(self::NOW);
		$this->assertSame('Die App „Benachrichtigungen“ ist deaktiviert, niemand konnte benachrichtigt werden', $logged[0][3]);
		$this->assertSame([], $this->visible);
	}
}
