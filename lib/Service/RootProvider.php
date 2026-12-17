<?php

declare(strict_types=1);

namespace OCA\FolderRetention\Service;

use OCA\FolderRetention\Model\RetentionRoot;
use OCP\Files\Config\IHomeMountProvider;
use OCP\Files\Config\IUserMountCache;
use OCP\IUser;
use OCP\IUserManager;

/**
 * Determines the areas to evaluate from the mount cache (oc_mounts):
 *  - team folders (groupfolders) – once each, no matter how many members
 *  - home storages – only the files/ part (not trash bin, versions, cache);
 *    accounts marked as workspace accounts appear with their display name
 * Shares (files_sharing), external storage etc. are skipped.
 *
 * Limitation: the mount cache only knows mounts of users who have logged in at least once since
 * the team folder was created, or whose file system has been set up.
 */
class RootProvider {
	public const GROUPFOLDER_PROVIDER = 'OCA\\GroupFolders\\Mount\\MountProvider';
	/** Remember at most this many users per team folder (deletion attempts go through their view) */
	private const MAX_USERS_PER_ROOT = 5;

	/** @var list<RetentionRoot>|null */
	private ?array $cache = null;

	public function __construct(
		private IUserManager $userManager,
		private IUserMountCache $mountCache,
		private FileCacheReader $fileCache,
		private Settings $settings,
		private ContentLanguage $language,
	) {
	}

	/** @return list<RetentionRoot> sorted by key() */
	public function getRoots(): array {
		if ($this->cache !== null) {
			return $this->cache;
		}

		/** @var array<string, array{kind: string, storage: int, root: int, path: string, label: string, users: list<string>}> $found */
		$found = [];
		$workspaces = $this->settings->workspaceAccounts();
		$this->userManager->callForSeenUsers(function (IUser $user) use (&$found, $workspaces) {
			foreach ($this->mountCache->getMountsForUser($user) as $mount) {
				$provider = $mount->getMountProvider();
				if ($provider === self::GROUPFOLDER_PROVIDER) {
					$key = 'team:' . $mount->getStorageId() . ':' . $mount->getRootId();
					if (!isset($found[$key])) {
						$found[$key] = [
							'kind' => RetentionRoot::KIND_TEAM,
							'storage' => $mount->getStorageId(),
							'root' => $mount->getRootId(),
							'path' => $mount->getRootInternalPath(),
							'label' => basename(rtrim($mount->getMountPoint(), '/')),
							'users' => [],
						];
					}
					if (count($found[$key]['users']) < self::MAX_USERS_PER_ROOT) {
						$found[$key]['users'][] = $user->getUID();
					}
				} elseif ($provider !== '' && is_a($provider, IHomeMountProvider::class, true)) {
					$filesId = $this->fileCache->getIdByPath($mount->getStorageId(), 'files');
					if ($filesId === null) {
						continue;
					}
					$key = 'home:' . $mount->getStorageId();
					$isWorkspace = in_array($user->getUID(), $workspaces, true);
					$found[$key] = [
						'kind' => $isWorkspace ? RetentionRoot::KIND_WORKSPACE : RetentionRoot::KIND_HOME,
						'storage' => $mount->getStorageId(),
						'root' => $filesId,
						'path' => 'files',
						'label' => $isWorkspace ? ($user->getDisplayName() ?: $user->getUID()) : $this->language->l10n()->t('Personal · %s', [$user->getUID()]),
						'users' => [$user->getUID()],
						'name' => $user->getDisplayName() !== '' ? $user->getDisplayName() : $user->getUID(),
					];
				}
			}
			return null;
		});

		$shown = $this->shownLabels($found);
		$roots = array_map(fn (string $key) => new RetentionRoot($found[$key]['kind'], $found[$key]['storage'], $found[$key]['root'], $found[$key]['path'], $found[$key]['label'], $found[$key]['users'], $shown[$key] ?? null), array_keys($found));
		usort($roots, fn (RetentionRoot $a, RetentionRoot $b) => strcmp($a->key(), $b->key()));
		return $this->cache = $roots;
	}

	/**
	 * Shown labels of personal areas: "Personal · <display name>". Accounts sharing a display name
	 * (case-insensitive) get their shortened account ID appended, so the tree tells them apart.
	 *
	 * @param array<string, array{kind: string, label: string, users: list<string>, name?: string}> $found
	 * @return array<string, string>
	 */
	public function shownLabels(array $found): array {
		$count = [];
		foreach ($found as $r) {
			if ($r['kind'] === RetentionRoot::KIND_HOME) {
				$k = mb_strtolower($r['name'] ?? $r['users'][0]);
				$count[$k] = ($count[$k] ?? 0) + 1;
			}
		}
		$out = [];
		foreach ($found as $key => $r) {
			if ($r['kind'] !== RetentionRoot::KIND_HOME) {
				continue;
			}
			$name = $r['name'] ?? $r['users'][0];
			if ($count[mb_strtolower($name)] > 1) {
				$name .= ' (' . self::shortId($r['users'][0]) . ')';
			}
			$out[$key] = $this->language->l10n()->t('Personal · %s', [$name]);
		}
		return $out;
	}

	/** Account ID short enough to read: whole up to 10 characters, else the first 8 and "…" */
	public static function shortId(string $uid): string {
		return mb_strlen($uid) <= 10 ? $uid : mb_substr($uid, 0, 8) . '…';
	}

	/**
	 * Area containing a folder/file, together with the folder chain up to the area root.
	 *
	 * @return array{0: RetentionRoot, 1: list<int>}|null
	 */
	public function locate(int $folderId): ?array {
		$entry = $this->fileCache->getEntry($folderId);
		if ($entry === null) {
			return null;
		}
		foreach ($this->getRoots() as $root) {
			if ($root->storageId !== $entry['storage'] || !$root->containsPath($entry['path'])) {
				continue;
			}
			$chain = $this->fileCache->chain($folderId, $root->rootId);
			if ($chain !== null) {
				return [$root, $chain];
			}
		}
		return null;
	}

	/** Does the folder exist, is it really a folder, and does it lie in a managed area? */
	public function isManagedFolder(int $folderId): bool {
		$entry = $this->fileCache->getEntry($folderId);
		return $entry !== null && $entry['isFolder'] && $this->locate($folderId) !== null;
	}

	public function reset(): void {
		$this->cache = null;
	}
}
