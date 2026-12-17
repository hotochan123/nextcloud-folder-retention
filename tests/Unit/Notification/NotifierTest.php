<?php

declare(strict_types=1);

namespace OCA\FolderRetention\Tests\Unit\Notification;

use OCA\FolderRetention\Notification\Notifier;
use OCA\FolderRetention\Tests\Unit\FakeL10N;
use OCP\IURLGenerator;
use OCP\L10N\IFactory;
use OCP\Notification\INotification;
use OCP\Notification\UnknownNotificationException;
use PHPUnit\Framework\TestCase;

/** AK3: the text and link of the notice in the recipient's language */
class NotifierTest extends TestCase {
	/** @var array<string, mixed> what prepare() set */
	private array $set = [];

	private function notifier(): Notifier {
		$factory = $this->createMock(IFactory::class);
		$factory->method('get')->willReturnCallback(fn (string $app, ?string $lang = null) => $lang === 'en' ? FakeL10N::en() : FakeL10N::de());
		$urls = $this->createMock(IURLGenerator::class);
		$urls->method('linkToRouteAbsolute')->willReturnCallback(fn (string $route, array $p) => "https://cloud/f/{$p['fileid']}#$route");
		$urls->method('imagePath')->willReturn('/apps/folder_retention/img/app-dark.svg');
		$urls->method('getAbsoluteURL')->willReturnCallback(fn (string $p) => 'https://cloud' . $p);
		return new Notifier($factory, $urls);
	}

	private function notification(string $app, array $subject, array $message): INotification {
		$n = $this->createMock(INotification::class);
		$n->method('getApp')->willReturn($app);
		$n->method('getSubject')->willReturn('deletion');
		$n->method('getSubjectParameters')->willReturn($subject);
		$n->method('getMessageParameters')->willReturn($message);
		foreach (['setParsedSubject', 'setParsedMessage', 'setLink', 'setIcon'] as $m) {
			$n->method($m)->willReturnCallback(function ($v) use ($n, $m) {
				$this->set[$m] = $v;
				return $n;
			});
		}
		return $n;
	}

	public function testSubjectMessageAndLink(): void {
		$n = $this->notification('folder_retention', ['count' => 7, 'from' => 1_797_584_400], [
			'files' => [['Bericht.pdf', '/Projekte/2025'], ['Angebot.docx', '/Vertrieb'], ['Notiz.txt', '/']],
			'more' => 4,
			'folderId' => 200,
		]);
		$this->notifier()->prepare($n, 'de');
		$this->assertSame('7 Dateien werden ab dem 1797584400 in den Papierkorb verschoben', $this->set['setParsedSubject']);
		$this->assertSame('Bericht.pdf (Projekte/2025), Angebot.docx (Vertrieb), Notiz.txt und 4 weitere', $this->set['setParsedMessage']);
		$this->assertSame('https://cloud/f/200#files.viewcontroller.showFile', $this->set['setLink']);
		$this->assertSame('https://cloud/apps/folder_retention/img/app-dark.svg', $this->set['setIcon']);
	}

	public function testEnglishSingular(): void {
		$n = $this->notification('folder_retention', ['count' => 1, 'from' => 5], ['files' => [['a.txt', '/X']], 'more' => 0, 'folderId' => 3]);
		$this->notifier()->prepare($n, 'en');
		$this->assertSame('1 file will be moved to the trash bin from 5', $this->set['setParsedSubject']);
		$this->assertSame('a.txt (X)', $this->set['setParsedMessage']);
	}

	public function testOtherAppsAreNotOurs(): void {
		$this->expectException(UnknownNotificationException::class);
		$this->notifier()->prepare($this->notification('files', [], []), 'de');
	}
}
