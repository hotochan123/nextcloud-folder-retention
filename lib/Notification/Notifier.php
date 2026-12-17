<?php

declare(strict_types=1);

namespace OCA\FolderRetention\Notification;

use OCA\FolderRetention\AppInfo\Application;
use OCP\IURLGenerator;
use OCP\L10N\IFactory;
use OCP\Notification\INotification;
use OCP\Notification\INotifier;
use OCP\Notification\UnknownNotificationException;

/**
 * Text of the notice before deletion (DeletionNotices), in the recipient's language:
 * "7 files will be moved to the trash bin from 17 December 2026", up to five files with their
 * folder, "and 2 more"; a click opens the folder with most of the files.
 */
class Notifier implements INotifier {
	public function __construct(
		private IFactory $l10nFactory,
		private IURLGenerator $urlGenerator,
	) {
	}

	public function getID(): string {
		return Application::APP_ID;
	}

	public function getName(): string {
		return $this->l10nFactory->get(Application::APP_ID)->t('Folder retention');
	}

	public function prepare(INotification $notification, string $languageCode): INotification {
		if ($notification->getApp() !== Application::APP_ID || $notification->getSubject() !== 'deletion') {
			throw new UnknownNotificationException();
		}
		$l = $this->l10nFactory->get(Application::APP_ID, $languageCode);
		$subject = $notification->getSubjectParameters();
		$count = (int)($subject['count'] ?? 0);
		$date = (string)$l->l('date', (int)($subject['from'] ?? 0), ['width' => 'long']);
		$notification->setParsedSubject($l->n(
			'%n file will be moved to the trash bin from %1$s',
			'%n files will be moved to the trash bin from %1$s',
			$count, [$date]));

		$message = $notification->getMessageParameters();
		$names = [];
		foreach (($message['files'] ?? []) as $file) {
			[$name, $dir] = [(string)($file[0] ?? ''), trim((string)($file[1] ?? ''), '/')];
			$names[] = $dir === '' ? $name : $l->t('%1$s (%2$s)', [$name, $dir]);
		}
		$list = implode(', ', $names);
		$more = (int)($message['more'] ?? 0);
		if ($more > 0) {
			$list = $l->n('%1$s and %n more', '%1$s and %n more', $more, [$list]);
		}
		$notification->setParsedMessage($list);

		$folderId = (int)($message['folderId'] ?? 0);
		if ($folderId > 0) {
			$notification->setLink($this->urlGenerator->linkToRouteAbsolute('files.viewcontroller.showFile', ['fileid' => $folderId]));
		}
		$notification->setIcon($this->urlGenerator->getAbsoluteURL($this->urlGenerator->imagePath(Application::APP_ID, 'app-dark.svg')));
		return $notification;
	}
}
