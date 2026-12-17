<?php

declare(strict_types=1);

namespace OCA\FolderRetention\Listener;

use OCA\Files\Event\LoadAdditionalScriptsEvent;
use OCA\FolderRetention\AppInfo\Application;
use OCA\FolderRetention\Service\Settings;
use OCA\FolderRetention\Service\TagService;
use OCP\AppFramework\Services\IInitialState;
use OCP\EventDispatcher\Event;
use OCP\EventDispatcher\IEventListener;
use OCP\Util;
use Psr\Log\LoggerInterface;

/**
 * Loads the badge and the sidebar tab into the Files app – only when the setting is on.
 * Also hands the names of the app's own tags to the script, which hides them in a narrow
 * file list so the file names stay readable.
 *
 * @template-implements IEventListener<Event>
 */
class FilesScriptListener implements IEventListener {
	public function __construct(
		private Settings $settings,
		private TagService $tags,
		private IInitialState $initialState,
		private LoggerInterface $logger,
	) {
	}

	public function handle(Event $event): void {
		if (!($event instanceof LoadAdditionalScriptsEvent) || !$this->settings->filesInfoEnabled()) {
			return;
		}
		$this->initialState->provideLazyInitialState('tag-names', function (): array {
			try {
				return $this->tags->managedTagNames();
			} catch (\Throwable $e) {
				// never break the Files app over a cosmetic detail
				$this->logger->warning('folder_retention: tag names for the Files app unavailable', ['exception' => $e]);
				return [];
			}
		});
		Util::addInitScript(Application::APP_ID, Application::APP_ID . '-files');
		Util::addTranslations(Application::APP_ID);
	}
}
