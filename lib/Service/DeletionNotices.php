<?php

declare(strict_types=1);

namespace OCA\FolderRetention\Service;

use DateTime;
use DateTimeImmutable;
use OCA\FolderRetention\AppInfo\Application;
use OCA\FolderRetention\Db\LogEntry;
use OCA\FolderRetention\Model\Decision;
use OCA\FolderRetention\Model\RetentionRoot;
use OCP\App\IAppManager;
use OCP\IConfig;
use OCP\Notification\IManager as INotificationManager;
use Psr\Log\LoggerInterface;
use Throwable;

/**
 * Notices before deletion (rules with "notify"). The run hands over each file whose notice is
 * due (add); flush() sends one Nextcloud notification per person – at most one per person and
 * day: a later run on the same day replaces it with one that covers all of that day's files –
 * and returns the log entries to write. Sending comes first: a file whose recipients all could
 * not be notified gets no entry, counts as not noticed and is not deleted; the next run tries
 * again. In simulation mode nobody is notified, the entry names who would have been.
 */
class DeletionNotices {
	/** user preference holding the day's notice of a person (see send()) */
	public const PREF = 'notice';
	public const OBJECT_TYPE = 'notice';
	/** files named in a notification; the rest is "and n more" */
	public const SHOWN_FILES = 5;
	/** names in a log message; the rest is "and n more" */
	private const LOGGED_NAMES = 10;

	/** @var list<array{root: RetentionRoot, decision: Decision, simulate: bool, recipients: list<array{uid: string, name: string, dir: string, folderId: int, file: string}>}> */
	private array $pending = [];

	public function __construct(
		private NoticeRecipients $recipients,
		private INotificationManager $notifications,
		private IConfig $config,
		private IAppManager $appManager,
		private Settings $settings,
		private ContentLanguage $language,
		private LoggerInterface $logger,
	) {
	}

	/**
	 * A file whose notice is due. An error while finding the recipients leaves it out: it is not
	 * noticed and so not deleted in this run.
	 */
	public function add(RetentionRoot $root, Decision $d, bool $simulate): void {
		try {
			$recipients = $this->recipients->forFile($root, $d->file);
		} catch (Throwable $e) {
			$this->logger->error('folder_retention: recipients of the notice for file ' . $d->file->fileId . ' could not be found – notice and deletion wait for the next run', ['exception' => $e]);
			return;
		}
		$this->pending[] = ['root' => $root, 'decision' => $d, 'simulate' => $simulate, 'recipients' => $recipients];
	}

	public function hasPending(): bool {
		return $this->pending !== [];
	}

	/**
	 * Send the collected notices and say what to log.
	 *
	 * @return list<array{0: RetentionRoot, 1: Decision, 2: string, 3: string}> root, decision, mode, message
	 */
	public function flush(int $now): array {
		$pending = $this->pending;
		$this->pending = [];
		if ($pending === []) {
			return [];
		}
		$l = $this->language->l10n();

		/** @var array<string, list<array{dir: string, folderId: int, file: string}>> $byUser */
		$byUser = [];
		foreach ($pending as $p) {
			if (!$p['simulate']) {
				foreach ($p['recipients'] as $r) {
					$byUser[$r['uid']][] = ['dir' => $r['dir'], 'folderId' => $r['folderId'], 'file' => $r['file']];
				}
			}
		}
		$appOn = $byUser === [] || $this->notificationsEnabled();
		$sent = [];
		if ($appOn) {
			foreach ($byUser as $uid => $files) {
				try {
					$this->send((string)$uid, $files, $now);
					$sent[$uid] = true;
				} catch (Throwable $e) {
					$this->logger->error('folder_retention: notice to ' . $uid . ' could not be sent – their files wait for the next run', ['exception' => $e]);
				}
			}
		}

		$out = [];
		foreach ($pending as $p) {
			$names = array_map(fn (array $r) => $r['name'], $p['recipients']);
			if ($p['simulate']) {
				$message = $names === [] ? $l->t('Nobody found to notify') : $l->t('Would notify: %s', [$this->nameList($names)]);
				$out[] = [$p['root'], $p['decision'], LogEntry::MODE_SIMULATION, $message];
				continue;
			}
			if ($names === []) {
				$message = $l->t('Nobody found to notify');
			} elseif (!$appOn) {
				$message = $l->t('The Notifications app is disabled, nobody could be notified');
			} else {
				$names = array_map(fn (array $r) => $r['name'], array_values(array_filter($p['recipients'], fn (array $r) => isset($sent[$r['uid']]))));
				if ($names === []) {
					continue; // nobody reached: no notice, so no deletion either
				}
				$message = $l->t('Notified: %s', [$this->nameList($names)]);
			}
			$out[] = [$p['root'], $p['decision'], LogEntry::MODE_REAL, $message];
		}
		return $out;
	}

	/** @param list<string> $names */
	private function nameList(array $names): string {
		$l = $this->language->l10n();
		$shown = implode(', ', array_slice($names, 0, self::LOGGED_NAMES));
		$more = count($names) - self::LOGGED_NAMES;
		return mb_substr($more > 0 ? $l->n('%1$s and %n more', '%1$s and %n more', $more, [$shown]) : $shown, 0, 900);
	}

	protected function notificationsEnabled(): bool {
		return $this->appManager->isEnabledForAnyone('notifications');
	}

	/**
	 * One notification per person and day: the day's state (count, first files, files per folder)
	 * lives in a user preference; the earlier notification of the day is replaced.
	 *
	 * @param list<array{dir: string, folderId: int, file: string}> $files
	 */
	private function send(string $uid, array $files, int $now): void {
		$day = (new DateTimeImmutable('@' . $now))->setTimezone($this->settings->timezone())->format('Y-m-d');
		$state = json_decode($this->config->getUserValue($uid, Application::APP_ID, self::PREF, ''), true);
		if (!is_array($state) || ($state['day'] ?? null) !== $day) {
			$state = ['day' => $day, 'from' => $now + Decision::NOTICE_LEAD, 'total' => 0, 'files' => [], 'folders' => []];
		}
		foreach ($files as $f) {
			$state['total']++;
			if (count($state['files']) < self::SHOWN_FILES) {
				$state['files'][] = [$f['file'], $f['dir']];
			}
			$key = (string)$f['folderId'];
			$state['folders'][$key] = ($state['folders'][$key] ?? 0) + 1;
		}
		$top = null;
		foreach ($state['folders'] as $id => $n) {
			if ($top === null || $n > $state['folders'][$top]) {
				$top = $id;
			}
		}
		$this->config->setUserValue($uid, Application::APP_ID, self::PREF, json_encode($state, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE));

		$old = $this->notifications->createNotification();
		$old->setApp(Application::APP_ID)->setUser($uid)->setObject(self::OBJECT_TYPE, $day);
		$this->notifications->markProcessed($old);

		$notification = $this->notifications->createNotification();
		$notification->setApp(Application::APP_ID)
			->setUser($uid)
			->setDateTime(new DateTime('@' . $now))
			->setObject(self::OBJECT_TYPE, $day)
			->setSubject('deletion', ['count' => (int)$state['total'], 'from' => (int)$state['from']])
			->setMessage('files', ['files' => $state['files'], 'more' => max(0, (int)$state['total'] - count($state['files'])), 'folderId' => (int)$top]);
		$this->notifications->notify($notification);
	}
}
