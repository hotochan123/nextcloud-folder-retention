<?php

declare(strict_types=1);

namespace OCA\FolderRetention\Service;

use OCP\IUserManager;

/**
 * Display names for accounts the app names (OIDC logins have long hex account IDs).
 *
 * Stored texts keep the account ID: log paths ("Personal · <uid>/…"), log messages ("… via
 * account <uid> …") and lock labels. This class recognises the ID in them when they are shown,
 * so old entries get the current name as well and nothing stored is rewritten. A deleted
 * account has no name: callers then show its ID.
 *
 * Recognition goes only through the app's own templates (in the current content language,
 * English and German), never "any word that equals an account ID".
 */
class AccountNames {
	/** Templates of Deleter that name an account; the account is %s or %1$s */
	public const MESSAGE_TEMPLATES = [
		'Moved to the trash bin via account %1$s (trash bin/activity name %1$s as the deleting user; folder_retention deleted it)',
		'File is gone but did not arrive in the trash bin (account %s) – Nextcloud deleted it permanently',
		'Account %s does not exist',
		'Account %s may not delete the file (missing delete permission, e.g. group permissions or ACL)',
		'No permission via user %1$s: %2$s',
		'Trash bin (files_trashbin) is not enabled for %s – deletion refused',
		'Filesystem for %1$s cannot be set up: %2$s',
		'Filesystem context for %1$s cannot be verified (view: %2$s) – deletion refused',
	];
	/** Label of a personal area, see RootProvider */
	public const PERSONAL_TEMPLATE = 'Personal · %s';

	private const MARK_ACCOUNT = "\x01A\x01";
	private const MARK_OTHER = "\x01B\x01";

	/** @var array<string, ?string> */
	private array $names = [];
	/** @var array<string, bool> lower-case display name → shared by several accounts */
	private array $shared = [];
	/** @var list<string>|null */
	private ?array $patterns = null;
	/** @var list<string>|null */
	private ?array $prefixes = null;

	public function __construct(
		private IUserManager $userManager,
		private ContentLanguage $language,
	) {
	}

	/** Current display name; null = no such account (deleted). An empty display name is the ID. */
	public function name(string $uid): ?string {
		if (!array_key_exists($uid, $this->names)) {
			$user = $uid === '' ? null : $this->userManager->get($uid);
			$this->names[$uid] = $user === null ? null : ($user->getDisplayName() !== '' ? $user->getDisplayName() : $uid);
		}
		return $this->names[$uid];
	}

	/**
	 * Name to show: the display name, with the shortened ID appended when another account has the
	 * same display name (as the tree does, RootProvider::shownLabels); null = account deleted.
	 */
	public function label(string $uid): ?string {
		$name = $this->name($uid);
		if ($name === null || $name === $uid) {
			return $name;
		}
		return $this->shared($name) ? $name . ' (' . RootProvider::shortId($uid) . ')' : $name;
	}

	/** Do two or more accounts have this display name (case-insensitive)? Cached per name. */
	private function shared(string $name): bool {
		$key = mb_strtolower($name);
		if (!array_key_exists($key, $this->shared)) {
			$same = 0;
			foreach ($this->userManager->searchDisplayName($name, 20) as $user) {
				if (mb_strtolower($user->getDisplayName()) === $key) {
					$same++;
				}
			}
			$this->shared[$key] = $same > 1;
		}
		return $this->shared[$key];
	}

	/** {id, name, label} for the API; name null = account deleted */
	public function describe(?string $uid): ?array {
		return $uid === null ? null : ['id' => $uid, 'name' => $this->name($uid), 'label' => $this->label($uid)];
	}

	/**
	 * Stored path of a personal area with the account's current name in place of its ID.
	 *
	 * @return array{path: string, accountId: ?string}
	 */
	public function personalPath(string $stored): array {
		foreach ($this->prefixes() as $prefix) {
			if (!str_starts_with($stored, $prefix)) {
				continue;
			}
			$rest = substr($stored, strlen($prefix));
			$slash = strpos($rest, '/');
			$uid = $slash === false ? $rest : substr($rest, 0, $slash);
			if ($uid === '') {
				continue;
			}
			$name = $this->label($uid);
			return [
				'path' => $name === null ? $stored : $prefix . $name . ($slash === false ? '' : substr($rest, $slash)),
				'accountId' => $uid,
			];
		}
		return ['path' => $stored, 'accountId' => null];
	}

	/** The account ID a stored log message names, or null */
	public function messageAccount(?string $message): ?string {
		if ($message === null || $message === '') {
			return null;
		}
		foreach ($this->patterns() as $pattern) {
			if (preg_match($pattern, $message, $m) === 1 && ($m['uid'] ?? '') !== '') {
				return $m['uid'];
			}
		}
		return null;
	}

	/** @return list<string> */
	private function prefixes(): array {
		if ($this->prefixes === null) {
			$this->prefixes = [];
			foreach ($this->language->storedLanguages() as $l) {
				$text = $l->t(self::PERSONAL_TEMPLATE, [self::MARK_ACCOUNT]);
				$at = strpos($text, self::MARK_ACCOUNT);
				if ($at !== false && $at > 0) {
					$this->prefixes[] = substr($text, 0, $at);
				}
			}
			$this->prefixes = array_values(array_unique($this->prefixes));
		}
		return $this->prefixes;
	}

	/** @return list<string> one anchored regex per template and language */
	private function patterns(): array {
		if ($this->patterns === null) {
			$this->patterns = [];
			foreach ($this->language->storedLanguages() as $l) {
				foreach (self::MESSAGE_TEMPLATES as $template) {
					$params = str_contains($template, '%2$s') ? [self::MARK_ACCOUNT, self::MARK_OTHER] : [self::MARK_ACCOUNT];
					$text = $l->t($template, $params);
					if (!str_contains($text, self::MARK_ACCOUNT)) {
						continue;
					}
					$regex = preg_quote($text, '/');
					$first = true;
					$regex = preg_replace_callback('/' . preg_quote(preg_quote(self::MARK_ACCOUNT, '/'), '/') . '/', function () use (&$first) {
						$out = $first ? '(?P<uid>.+?)' : '(?P=uid)';
						$first = false;
						return $out;
					}, $regex) ?? $regex;
					$regex = str_replace(preg_quote(self::MARK_OTHER, '/'), '.*', $regex);
					$this->patterns[] = '/^' . $regex . '$/su';
				}
			}
			$this->patterns = array_values(array_unique($this->patterns));
		}
		return $this->patterns;
	}
}
