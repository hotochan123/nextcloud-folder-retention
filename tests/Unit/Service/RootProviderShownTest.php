<?php

declare(strict_types=1);

namespace OCA\FolderRetention\Tests\Unit\Service;

use OCA\FolderRetention\Model\RetentionRoot;
use OCA\FolderRetention\Service\ContentLanguage;
use OCA\FolderRetention\Service\FileCacheReader;
use OCA\FolderRetention\Service\RootProvider;
use OCA\FolderRetention\Service\Settings;
use OCA\FolderRetention\Tests\Unit\FakeL10N;
use OCP\Files\Config\IUserMountCache;
use OCP\IUserManager;
use PHPUnit\Framework\TestCase;

/**
 * AK3: personal areas are shown as "Personal · <display name>"; accounts sharing a display name
 * get their shortened ID; the stored label keeps the ID.
 */
class RootProviderShownTest extends TestCase {
	public function testShownLabelsUseDisplayNamesAndTellTwinsApart(): void {
		$language = $this->createMock(ContentLanguage::class);
		$language->method('l10n')->willReturn(FakeL10N::en());
		$provider = new RootProvider($this->createMock(IUserManager::class), $this->createMock(IUserMountCache::class),
			$this->createMock(FileCacheReader::class), $this->createMock(Settings::class), $language);
		$home = fn (string $uid, string $name) => ['kind' => RetentionRoot::KIND_HOME, 'label' => "Personal · $uid", 'users' => [$uid], 'name' => $name];
		$shown = $provider->shownLabels([
			'home:1' => $home('a3f9e1b2c4d5e6f708192a3b4c5d6e7f', 'Anna Müller'),
			'home:2' => $home('b77c04d1aa', 'anna müller'),
			'home:3' => $home('zed', 'Bert'),
			'team:4' => ['kind' => RetentionRoot::KIND_TEAM, 'label' => 'Team', 'users' => ['zed']],
		]);
		$this->assertSame([
			'home:1' => 'Personal · Anna Müller (a3f9e1b2…)',
			'home:2' => 'Personal · anna müller (b77c04d1aa)',
			'home:3' => 'Personal · Bert',
		], $shown);
	}

	public function testShownPathKeepsStoredPathApart(): void {
		$root = new RetentionRoot(RetentionRoot::KIND_HOME, 5, 50, 'files', 'Personal · a3f9', ['a3f9'], 'Personal · Anna');
		$this->assertSame('Personal · Anna/Docs/x.pdf', $root->shownPath('files/Docs/x.pdf'));
		$this->assertSame('Personal · Anna', $root->shownPath('files'));
		$this->assertSame('Personal · a3f9/Docs/x.pdf', $root->displayPath('files/Docs/x.pdf'), 'stored form unchanged');
		$team = new RetentionRoot(RetentionRoot::KIND_TEAM, 1, 10, '__groupfolders/1', 'Team', []);
		$this->assertSame('Team/a', $team->shownPath('__groupfolders/1/a'));
	}
}
