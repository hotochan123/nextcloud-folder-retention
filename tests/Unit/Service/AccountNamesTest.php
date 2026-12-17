<?php

declare(strict_types=1);

namespace OCA\FolderRetention\Tests\Unit\Service;

use OCA\FolderRetention\Service\AccountNames;
use OCA\FolderRetention\Service\ContentLanguage;
use OCA\FolderRetention\Tests\Unit\FakeL10N;
use OCP\IUser;
use OCP\IUserManager;
use PHPUnit\Framework\TestCase;

/**
 * Display names for account IDs in stored texts (AK1, AK2): recognised only through the app's
 * own templates, in English and German.
 */
class AccountNamesTest extends TestCase {
	private const HEX = 'a3f9e1b2c4d5e6f708192a3b4c5d6e7f';

	/** @param array<string, string> $users uid → display name */
	private function names(array $users): AccountNames {
		$userManager = $this->createMock(IUserManager::class);
		$userManager->method('get')->willReturnCallback(function (string $uid) use ($users) {
			if (!array_key_exists($uid, $users)) {
				return null;
			}
			$user = $this->createMock(IUser::class);
			$user->method('getDisplayName')->willReturn($users[$uid]);
			return $user;
		});
		$userManager->method('searchDisplayName')->willReturnCallback(function (string $pattern) use ($users) {
			$out = [];
			foreach ($users as $name) {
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
		return new AccountNames($userManager, $language);
	}

	public function testNameIsDisplayNameOrNull(): void {
		$names = $this->names([self::HEX => 'Anna Müller', 'blank' => '']);
		$this->assertSame('Anna Müller', $names->name(self::HEX));
		$this->assertSame('blank', $names->name('blank'), 'no display name: the ID');
		$this->assertNull($names->name('gone'), 'deleted account');
		$this->assertNull($names->name(''));
	}

	public function testPersonalPathInBothLanguages(): void {
		$names = $this->names([self::HEX => 'Anna Müller', 'bob' => 'Bob']);
		$this->assertSame(['path' => 'Personal · Anna Müller/Docs', 'accountId' => self::HEX], $names->personalPath('Personal · ' . self::HEX . '/Docs'));
		$this->assertSame(['path' => 'Persönlich · Bob', 'accountId' => 'bob'], $names->personalPath('Persönlich · bob'));
		$this->assertSame(['path' => 'Team/Personal · bob', 'accountId' => null], $names->personalPath('Team/Personal · bob'), 'team folder path');
		$this->assertSame(['path' => 'Persönlich · gone/x.pdf', 'accountId' => 'gone'], $names->personalPath('Persönlich · gone/x.pdf'), 'deleted account keeps its ID');
		$this->assertSame(['path' => 'SVZ Workspace', 'accountId' => null], $names->personalPath('SVZ Workspace'));
	}

	public function testMessageAccountFromTemplates(): void {
		$names = $this->names([]);
		$via = 'Moved to the trash bin via account %1$s (trash bin/activity name %1$s as the deleting user; folder_retention deleted it)';
		foreach ([self::HEX, 'bob', 'Anna Maria Müller', 'x.y@example.org'] as $uid) {
			$this->assertSame($uid, $names->messageAccount(FakeL10N::en()->t($via, [$uid])), "en: $uid");
			$this->assertSame($uid, $names->messageAccount(FakeL10N::de()->t($via, [$uid])), "de: $uid");
		}
		$this->assertSame('carol', $names->messageAccount(FakeL10N::de()->t('No permission via user %1$s: %2$s', ['carol', 'Forbidden: bin'])));
		$this->assertSame('carol', $names->messageAccount(FakeL10N::en()->t('File is gone but did not arrive in the trash bin (account %s) – Nextcloud deleted it permanently', ['carol'])));
		$this->assertSame('dave', $names->messageAccount(FakeL10N::de()->t('Account %s does not exist', ['dave'])));
	}

	/** Risk: a word of a message that is no account template is never taken for an account */
	public function testNoMatchOutsideTemplates(): void {
		$names = $this->names(['bin' => 'Bin Smith', 'admin' => 'Admin']);
		$this->assertNull($names->messageAccount('File not found in any user view'));
		$this->assertNull($names->messageAccount('Moved to the trash bin by admin'));
		$this->assertNull($names->messageAccount(null));
		$this->assertNull($names->messageAccount(''));
	}

	/** Round 1 (user test): two accounts with one display name get their shortened ID wherever the log names them */
	public function testSharedDisplayNameGetsTheShortId(): void {
		$twin = 'b77c04d1aa99ffee0011223344556677';
		$names = $this->names([self::HEX => 'Anna Müller', $twin => 'anna müller', 'bob' => 'Bob', 'short' => 'Bob']);
		$this->assertSame('Anna Müller (a3f9e1b2…)', $names->label(self::HEX));
		$this->assertSame('anna müller (b77c04d1…)', $names->label($twin));
		$this->assertSame('Bob (bob)', $names->label('bob'), 'short IDs are shown whole');
		$this->assertSame(['path' => 'Personal · Anna Müller (a3f9e1b2…)/Docs', 'accountId' => self::HEX], $names->personalPath('Personal · ' . self::HEX . '/Docs'));
		$this->assertSame(['id' => self::HEX, 'name' => 'Anna Müller', 'label' => 'Anna Müller (a3f9e1b2…)'], $names->describe(self::HEX));
		$only = $this->names([self::HEX => 'Anna Müller', 'x' => 'Anna Müller-Lüdenscheid']);
		$this->assertSame('Anna Müller', $only->label(self::HEX), 'a longer name that contains it is no twin');
		$this->assertNull($only->label('gone'));
	}
}
