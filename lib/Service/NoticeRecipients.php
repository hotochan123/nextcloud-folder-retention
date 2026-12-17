<?php

declare(strict_types=1);

namespace OCA\FolderRetention\Service;

use OCA\FolderRetention\Model\FileRow;
use OCA\FolderRetention\Model\RetentionRoot;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\Files\IRootFolder;
use OCP\IDBConnection;
use OCP\IUserManager;
use Psr\Log\LoggerInterface;
use Throwable;

/**
 * Who hears about a file's deletion: the people who created or edited it, from the activity
 * (actor of "file created"/"file changed") and from the authors of its versions (personal and
 * team folder versions). Nobody found: the owner of a personal area. Workspace accounts and team
 * folders have no owner who is a person. Only enabled accounts that can still see the file.
 *
 * Reads the tables of other apps (activity, files_versions, groupfolders) directly; a missing
 * table (app not installed) only means fewer candidates.
 */
class NoticeRecipients {
	/** @var array<string, bool> table name → exists */
	private array $tables = [];
	/** @var array<string, \OCP\Files\Folder|false> uid → user folder (false = cannot be set up) */
	private array $userFolders = [];

	public function __construct(
		private IDBConnection $db,
		private IUserManager $userManager,
		private IRootFolder $rootFolder,
		private Settings $settings,
		private LoggerInterface $logger,
	) {
	}

	/**
	 * @return list<array{uid: string, name: string, dir: string, folderId: int, file: string}> one per person, sorted by name;
	 *                                                                                        dir = folder of the file in that person's view
	 */
	public function forFile(RetentionRoot $root, FileRow $file): array {
		$candidates = $this->workedOn($file->fileId);
		$out = $this->visible($candidates, $file->fileId);
		if ($out === [] && $root->kind === RetentionRoot::KIND_HOME && isset($root->userIds[0])) {
			$out = $this->visible([$root->userIds[0]], $file->fileId);
		}
		usort($out, fn (array $a, array $b) => strnatcasecmp($a['name'], $b['name']) ?: strcmp($a['uid'], $b['uid']));
		return $out;
	}

	/**
	 * Account IDs from activity and versions, without empty actors (public link uploads).
	 *
	 * @return list<string>
	 */
	public function workedOn(int $fileId): array {
		$uids = [];
		if ($this->tableExists('activity')) {
			$qb = $this->db->getQueryBuilder();
			$qb->selectDistinct('user')->from('activity')
				->where($qb->expr()->eq('object_type', $qb->createNamedParameter('files')))
				->andWhere($qb->expr()->eq('object_id', $qb->createNamedParameter($fileId, IQueryBuilder::PARAM_INT)))
				->andWhere($qb->expr()->in('type', $qb->createNamedParameter(['file_created', 'file_changed'], IQueryBuilder::PARAM_STR_ARRAY)));
			$result = $qb->executeQuery();
			while (($uid = $result->fetchOne()) !== false) {
				$uids[(string)$uid] = true;
			}
			$result->closeCursor();
		}
		foreach (['files_versions', 'group_folders_versions'] as $table) {
			if (!$this->tableExists($table)) {
				continue;
			}
			$qb = $this->db->getQueryBuilder();
			$qb->select('metadata')->from($table)
				->where($qb->expr()->eq('file_id', $qb->createNamedParameter($fileId, IQueryBuilder::PARAM_INT)));
			$result = $qb->executeQuery();
			while (($metadata = $result->fetchOne()) !== false) {
				$author = self::authorOf(is_string($metadata) ? $metadata : null);
				if ($author !== null) {
					$uids[$author] = true;
				}
			}
			$result->closeCursor();
		}
		unset($uids['']);
		return array_map('strval', array_keys($uids));
	}

	/**
	 * Author of a version from its metadata column – JSON text, decoded here: no JSON functions
	 * in SQL across four databases.
	 */
	public static function authorOf(?string $metadata): ?string {
		$decoded = $metadata === null ? null : json_decode($metadata, true);
		$author = is_array($decoded) ? ($decoded['author'] ?? null) : null;
		return is_string($author) && $author !== '' ? $author : null;
	}

	/**
	 * Enabled accounts that see the file, no workspace accounts.
	 *
	 * @param list<string> $uids
	 * @return list<array{uid: string, name: string, dir: string, folderId: int, file: string}>
	 */
	private function visible(array $uids, int $fileId): array {
		$out = [];
		foreach ($uids as $uid) {
			if ($this->settings->isWorkspaceAccount($uid)) {
				continue;
			}
			$user = $this->userManager->get($uid);
			if ($user === null || !$user->isEnabled()) {
				continue;
			}
			$folder = $this->userFolder($uid);
			if ($folder === null) {
				continue;
			}
			try {
				$node = $folder->getFirstNodeById($fileId);
				if ($node === null) {
					continue;
				}
				$parent = $node->getParent();
				$dir = (string)$folder->getRelativePath($parent->getPath());
				$out[] = [
					'uid' => $uid,
					'name' => $user->getDisplayName() !== '' ? $user->getDisplayName() : $uid,
					'dir' => $dir,
					'folderId' => (int)$parent->getId(),
					'file' => $node->getName(),
				];
			} catch (Throwable $e) {
				$this->logger->info('folder_retention: cannot check whether ' . $uid . ' sees file ' . $fileId . ' – not notified', ['exception' => $e]);
			}
		}
		return $out;
	}

	private function userFolder(string $uid): ?\OCP\Files\Folder {
		if (!array_key_exists($uid, $this->userFolders)) {
			try {
				$this->userFolders[$uid] = $this->rootFolder->getUserFolder($uid);
			} catch (Throwable $e) {
				$this->logger->info('folder_retention: files of ' . $uid . ' cannot be set up – not notified', ['exception' => $e]);
				$this->userFolders[$uid] = false;
			}
		}
		return $this->userFolders[$uid] ?: null;
	}

	private function tableExists(string $table): bool {
		return $this->tables[$table] ??= $this->db->tableExists($table);
	}

	/** After a run: forget the user folders (mounts may change before the next run) */
	public function reset(): void {
		$this->userFolders = [];
	}
}
