<?php

declare(strict_types=1);

namespace OCA\FolderRetention\Model;

/**
 * Evaluation of a file: which rule applies and from when it may be deleted.
 */
final class Decision {
	public const SKIP_NEVER = 'never';
	public const SKIP_NO_DATE = 'no_date';
	public const SKIP_PERSONAL = 'personal_default';
	/**
	 * Rules with "notify": the people who worked on a file are noticed at the earliest this long
	 * before the rule's due date, and the file is deleted at the earliest this long after its notice
	 */
	public const NOTICE_LEAD = 86400;

	public function __construct(
		public readonly FileRow $file,
		public readonly Resolution $resolution,
		public readonly ?ReferenceDate $reference,
		/**
		 * from when the file may be deleted; null = never deleted (see $skipReason). With "notify"
		 * at the earliest NOTICE_LEAD after the notice (or after now, while there is none yet)
		 */
		public readonly ?int $expiresAt,
		public readonly ?string $skipReason = null,
		/** due date by the rule alone, without the notice delay; null as $expiresAt */
		public readonly ?int $ruleExpiresAt = null,
		/** "notify" rule, no valid notice yet and its notice window has begun: notice now */
		public readonly bool $noticeDue = false,
	) {
	}

	public function isDueAt(int $now): bool {
		return $this->expiresAt !== null && $this->expiresAt <= $now;
	}
}
