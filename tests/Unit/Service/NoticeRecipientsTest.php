<?php

declare(strict_types=1);

namespace OCA\FolderRetention\Tests\Unit\Service;

use OCA\FolderRetention\Model\FileRow;
use OCA\FolderRetention\Model\RetentionRoot;
use OCA\FolderRetention\Service\NoticeRecipients;
use OCA\FolderRetention\Service\Settings;
use OCP\Files\File;
use OCP\Files\Folder;
use OCP\Files\IRootFolder;
use OCP\IDBConnection;
use OCP\IUser;
use OCP\IUserManager;
use PHPUnit\Framework\TestCase;
use Psr\Log\NullLogger;

/**
 * AK4: who hears about a deletion. The candidates (activity + version authors) come from a fake
 * workedOn(); the SQL behind it runs in dev/it S36. Here: visibility, disabled and workspace
 * accounts, the owner fallback per kind of area, the folder in the person's own view.
 */
class NoticeRecipientsTest extends TestCase {
	private const FILE = 42;

	/** @var list<string> */
	private array $workedOn = [];
	/** @var array<string, array{enabled: bool, name: string, dir: ?string}> dir null = does not see the file */
	private array $users = [];
	/** @var list<string> */
	private array $workspaces = [];

	private function recipients(): NoticeRecipients {
		$userManager = $this->createMock(IUserManager::class);
		$userManager->method('get')->willReturnCallback(function (string $uid) {
			if (!isset($this->users[$uid])) {
				return null;
			}
			$user = $this->createMock(IUser::class);
			$user->method('isEnabled')->willReturn($this->users[$uid]['enabled']);
			$user->method('getDisplayName')->willReturn($this->users[$uid]['name']);
			return $user;
		});
		$rootFolder = $this->createMock(IRootFolder::class);
		$rootFolder->method('getUserFolder')->willReturnCallback(function (string $uid) {
			$dir = $this->users[$uid]['dir'] ?? null;
			$folder = $this->createMock(Folder::class);
			$folder->method('getRelativePath')->willReturnCallback(fn (string $p) => substr($p, strlen("/$uid/files")) ?: '/');
			if ($dir === null) {
				$folder->method('getFirstNodeById')->willReturn(null);
				return $folder;
			}
			$parent = $this->createMock(Folder::class);
			$parent->method('getPath')->willReturn("/$uid/files" . $dir);
			$parent->method('getId')->willReturn(crc32($uid . $dir) % 1000);
			$file = $this->createMock(File::class);
			$file->method('getParent')->willReturn($parent);
			$file->method('getName')->willReturn('Bericht.pdf');
			$folder->method('getFirstNodeById')->willReturnCallback(fn (int $id) => $id === self::FILE ? $file : null);
			return $folder;
		});
		$settings = $this->createMock(Settings::class);
		$settings->method('isWorkspaceAccount')->willReturnCallback(fn (string $uid) => in_array($uid, $this->workspaces, true));

		$workedOn = fn () => $this->workedOn;
		return new class($this->createMock(IDBConnection::class), $userManager, $rootFolder, $settings, new NullLogger(), $workedOn) extends NoticeRecipients {
			public function __construct($db, $users, $root, $settings, $logger, private \Closure $fake) {
				parent::__construct($db, $users, $root, $settings, $logger);
			}

			public function workedOn(int $fileId): array {
				return ($this->fake)();
			}
		};
	}

	private function root(string $kind, array $userIds = ['anna']): RetentionRoot {
		return new RetentionRoot($kind, 1, 10, $kind === RetentionRoot::KIND_TEAM ? '__groupfolders/1' : 'files', 'X', $userIds);
	}

	private function file(): FileRow {
		return new FileRow(self::FILE, 1, 10, 'files/Projekte/Bericht.pdf', 1, null, 1);
	}

	public function testCreatorsAndEditorsWhoSeeTheFileSortedByName(): void {
		$this->workedOn = ['zoe', 'bob', 'carl', 'gone', 'off'];
		$this->users = [
			'zoe' => ['enabled' => true, 'name' => 'Zoë Adler', 'dir' => '/Geteilt'],
			'bob' => ['enabled' => true, 'name' => 'Bob Bauer', 'dir' => '/Projekte'],
			'carl' => ['enabled' => true, 'name' => 'Carl', 'dir' => null], // share removed: cannot see it
			'off' => ['enabled' => false, 'name' => 'Off', 'dir' => '/Projekte'],
		];
		$out = $this->recipients()->forFile($this->root(RetentionRoot::KIND_HOME), $this->file());
		$this->assertSame(['bob', 'zoe'], array_column($out, 'uid'));
		$this->assertSame(['Bob Bauer', 'Zoë Adler'], array_column($out, 'name'));
		$this->assertSame(['/Projekte', '/Geteilt'], array_column($out, 'dir'), 'the folder in each person\'s own view');
		$this->assertSame('Bericht.pdf', $out[0]['file']);
	}

	public function testNobodyFoundFallsBackToTheOwnerOfAPersonalArea(): void {
		$this->workedOn = [];
		$this->users = ['anna' => ['enabled' => true, 'name' => 'Anna', 'dir' => '/Projekte']];
		$out = $this->recipients()->forFile($this->root(RetentionRoot::KIND_HOME), $this->file());
		$this->assertSame(['anna'], array_column($out, 'uid'));

		// only candidates who cannot see it any more: the owner too
		$this->workedOn = ['carl'];
		$this->users['carl'] = ['enabled' => true, 'name' => 'Carl', 'dir' => null];
		$this->assertSame(['anna'], array_column($this->recipients()->forFile($this->root(RetentionRoot::KIND_HOME), $this->file()), 'uid'));
	}

	public function testWorkspaceAccountsAndTeamFoldersHaveNoOwnerToFallBackTo(): void {
		$this->workedOn = [];
		$this->users = ['anna' => ['enabled' => true, 'name' => 'Anna', 'dir' => '/Projekte']];
		$this->assertSame([], $this->recipients()->forFile($this->root(RetentionRoot::KIND_WORKSPACE), $this->file()));
		$this->assertSame([], $this->recipients()->forFile($this->root(RetentionRoot::KIND_TEAM, ['anna', 'bob']), $this->file()));
	}

	public function testAWorkspaceAccountIsNeverNotifiedEvenAsEditor(): void {
		$this->workedOn = ['svz', 'bob'];
		$this->workspaces = ['svz'];
		$this->users = [
			'svz' => ['enabled' => true, 'name' => 'SVZ Workspace', 'dir' => '/Ablage'],
			'bob' => ['enabled' => true, 'name' => 'Bob', 'dir' => '/SVZ/Ablage'],
		];
		$out = $this->recipients()->forFile($this->root(RetentionRoot::KIND_WORKSPACE, ['svz']), $this->file());
		$this->assertSame(['bob'], array_column($out, 'uid'));
	}

	public function testOwnerWhoIsDisabledIsNotNotified(): void {
		$this->users = ['anna' => ['enabled' => false, 'name' => 'Anna', 'dir' => '/Projekte']];
		$this->assertSame([], $this->recipients()->forFile($this->root(RetentionRoot::KIND_HOME), $this->file()));
	}

	public function testAuthorOfVersionMetadata(): void {
		$this->assertSame('bob', NoticeRecipients::authorOf('{"author":"bob","label":""}'));
		$this->assertNull(NoticeRecipients::authorOf('{"label":"v1"}'));
		$this->assertNull(NoticeRecipients::authorOf('not json'));
		$this->assertNull(NoticeRecipients::authorOf(null));
		$this->assertNull(NoticeRecipients::authorOf('{"author":""}'));
	}
}
