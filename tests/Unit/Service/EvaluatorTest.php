<?php

declare(strict_types=1);

namespace OCA\FolderRetention\Tests\Unit\Service;

use DateTimeImmutable;
use DateTimeZone;
use OCA\FolderRetention\Model\Basis;
use OCA\FolderRetention\Model\Decision;
use OCA\FolderRetention\Model\FileRow;
use OCA\FolderRetention\Model\Period;
use OCA\FolderRetention\Model\PeriodUnit;
use OCA\FolderRetention\Model\RetentionRule;
use OCA\FolderRetention\Model\RuleSet;
use OCA\FolderRetention\Model\Scope;
use OCA\FolderRetention\Service\Evaluator;
use OCA\FolderRetention\Service\RuleResolver;
use PHPUnit\Framework\TestCase;

class EvaluatorTest extends TestCase {
	private Evaluator $evaluator;
	private DateTimeZone $tz;
	private RuleSet $rules;
	private int $now;

	protected function setUp(): void {
		$this->evaluator = new Evaluator(new RuleResolver());
		$this->tz = new DateTimeZone('Europe/Berlin');
		$this->now = $this->ts('2026-12-31 12:00');
		$this->rules = new RuleSet(
			new RetentionRule(1, null, Period::of(1, PeriodUnit::Month), null),
			[
				10 => new RetentionRule(2, 10, Period::never(), Scope::Inherit),
				20 => new RetentionRule(3, 20, Period::of(1, PeriodUnit::Week), Scope::Inherit, Basis::Modified),
			],
		);
	}

	private function ts(string $d): int {
		return (new DateTimeImmutable($d, $this->tz))->getTimestamp();
	}

	private function file(int $parent, ?int $created, ?int $upload, int $mtime): FileRow {
		return new FileRow(99, 1, $parent, 'x/y.txt', $mtime, $created, $upload);
	}

	/** folder 30: 1 week from upload, with "notify" */
	private function notifyRules(): RuleSet {
		return new RuleSet($this->rules->default, [30 => new RetentionRule(4, 30, Period::of(1, PeriodUnit::Week), Scope::Inherit, Basis::Created, notify: true)]);
	}

	private function notifyFile(int $upload, ?int $noticedAt): FileRow {
		return new FileRow(99, 1, 30, 'x/y.txt', $upload, null, $upload, noticedAt: $noticedAt);
	}

	public function testNotifyOverdueWithoutNoticeIsNoticedNowAndDeletedADayLater(): void {
		$d = $this->evaluator->evaluate($this->notifyFile($this->ts('2026-12-01 12:00'), null), [30, 1], $this->notifyRules(), true, $this->tz, $this->now);
		$this->assertSame($this->ts('2026-12-08 12:00'), $d->ruleExpiresAt);
		$this->assertTrue($d->noticeDue);
		$this->assertSame($this->now + 86400, $d->expiresAt);
		$this->assertFalse($d->isDueAt($this->now));
	}

	public function testNotifyNoticeWindowOpensOneDayBeforeTheRuleDate(): void {
		// due by the rule in 25 hours: no notice yet, the rule date stands
		$upload = $this->now + 25 * 3600 - 7 * 86400;
		$d = $this->evaluator->evaluate($this->notifyFile($upload, null), [30, 1], $this->notifyRules(), true, $this->tz, $this->now);
		$this->assertFalse($d->noticeDue);
		$this->assertSame($d->ruleExpiresAt, $d->expiresAt);

		// due by the rule in 23 hours: notice now, deletion a day from now (one hour after the rule date)
		$upload = $this->now + 23 * 3600 - 7 * 86400;
		$d = $this->evaluator->evaluate($this->notifyFile($upload, null), [30, 1], $this->notifyRules(), true, $this->tz, $this->now);
		$this->assertTrue($d->noticeDue);
		$this->assertSame($this->now + 86400, $d->expiresAt);
	}

	public function testNotifyNoticedFileIsDueADayAfterTheNotice(): void {
		$upload = $this->ts('2026-12-01 12:00');
		$noticed = $this->now - 3600;
		$d = $this->evaluator->evaluate($this->notifyFile($upload, $noticed), [30, 1], $this->notifyRules(), true, $this->tz, $this->now);
		$this->assertFalse($d->noticeDue);
		$this->assertSame($noticed + 86400, $d->expiresAt);
		$this->assertFalse($d->isDueAt($this->now));
		$this->assertTrue($d->isDueAt($noticed + 86400));
	}

	public function testNotifyNoticeBeforeAModificationNeedsANewOne(): void {
		// basis "modified": the notice of the old due date does not count after the file changed
		$rules = new RuleSet($this->rules->default, [30 => new RetentionRule(4, 30, Period::of(1, PeriodUnit::Week), Scope::Inherit, Basis::Modified, notify: true)]);
		$oldNotice = $this->ts('2026-12-10 12:00');
		$f = new FileRow(99, 1, 30, 'x/y.txt', $this->ts('2026-12-20 12:00'), null, $this->ts('2026-01-01'), noticedAt: $oldNotice);
		$d = $this->evaluator->evaluate($f, [30, 1], $rules, true, $this->tz, $this->now);
		$this->assertSame($this->ts('2026-12-27 12:00'), $d->ruleExpiresAt);
		$this->assertTrue($d->noticeDue, 'notice of 10 Dec is older than the new notice window');
		$this->assertSame($this->now + 86400, $d->expiresAt);
	}

	public function testWithoutNotifyTheNoticeChangesNothing(): void {
		$f = $this->file(5, null, $this->ts('2026-08-01 12:00'), $this->ts('2026-08-01 12:00'));
		$d = $this->evaluator->evaluate($f->withNotice($this->now), [5, 1], $this->rules, true, $this->tz, $this->now);
		$this->assertSame($this->ts('2026-09-01 12:00'), $d->expiresAt);
		$this->assertFalse($d->noticeDue);
	}

	public function testDefaultRuleUsesUploadTime(): void {
		// The client's creation time (years back) does not count – only storage in Nextcloud
		$f = $this->file(5, $this->ts('2019-01-01 12:00'), $this->ts('2026-08-01 12:00'), $this->ts('2026-09-20 12:00'));
		$d = $this->evaluator->evaluate($f, [5, 1], $this->rules, true, $this->tz, $this->now);
		$this->assertSame($this->ts('2026-09-01 12:00'), $d->expiresAt);
		$this->assertTrue($d->isDueAt($this->ts('2026-09-25 00:00')));
		$this->assertFalse($d->isDueAt($this->ts('2026-09-01 11:59')));
		$this->assertSame('upload', $d->reference->source);
	}

	public function testWithoutUploadTimeUsesFirstSeenNotMtime(): void {
		// files:scan or legacy files: an old mtime must not make a file due immediately
		$f = new FileRow(99, 1, 5, 'x/y.txt', $this->ts('2010-01-01'), $this->ts('2010-01-01'), 0, firstSeen: $this->ts('2026-12-01 12:00'));
		$d = $this->evaluator->evaluate($f, [5, 1], $this->rules, true, $this->tz, $this->now);
		$this->assertSame('seen', $d->reference->source);
		$this->assertSame($this->ts('2027-01-01 12:00'), $d->expiresAt);
		$this->assertFalse($d->isDueAt($this->now));
	}

	public function testWithoutUploadTimeAndFirstSeenIsNeverDue(): void {
		$f = $this->file(5, $this->ts('2010-01-01'), null, $this->ts('2010-01-01'));
		$d = $this->evaluator->evaluate($f, [5, 1], $this->rules, true, $this->tz, $this->now);
		$this->assertSame(Decision::SKIP_NO_DATE, $d->skipReason);
	}

	public function testFutureMtimeIsCappedToNow(): void {
		$f = $this->file(20, null, null, $this->ts('2099-01-01'));
		$d = $this->evaluator->evaluate($f, [20, 1], $this->rules, true, $this->tz, $this->now);
		$this->assertSame($this->now, $d->reference->timestamp);
		$this->assertFalse($d->isDueAt($this->now));
	}

	public function testRestoredFileCountsFromLastDeletion(): void {
		// File was deleted and restored on 2026-12-30: reference date = deletion, not upload
		$f = new FileRow(99, 1, 5, 'x/y.txt', $this->ts('2026-01-01'), null, $this->ts('2026-01-01'), lastDeleted: $this->ts('2026-12-30 03:00'));
		$d = $this->evaluator->evaluate($f, [5, 1], $this->rules, true, $this->tz, $this->now);
		$this->assertSame('restored', $d->reference->source);
		$this->assertFalse($d->isDueAt($this->now), 'nächste Nacht nicht erneut löschen');
		$this->assertSame($this->ts('2027-01-30 03:00'), $d->expiresAt);
	}

	public function testFileRestoredLaterCountsFromFirstSeenAfterRestore(): void {
		// Deleted 2026-11-01, only restored and seen on 2026-12-30 (one-month retention period)
		$f = new FileRow(99, 1, 5, 'x/y.txt', $this->ts('2026-01-01'), null, $this->ts('2026-01-01'),
			firstSeen: $this->ts('2026-12-30 03:00'), lastDeleted: $this->ts('2026-11-01 03:00'));
		$d = $this->evaluator->evaluate($f, [5, 1], $this->rules, true, $this->tz, $this->now);
		$this->assertSame('restored', $d->reference->source);
		$this->assertFalse($d->isDueAt($this->now), 'Wiederherstellung später als eine Frist nach der Löschung');
		$this->assertSame($this->ts('2027-01-30 03:00'), $d->expiresAt);
	}

	public function testNeverRuleIsNeverDue(): void {
		$f = $this->file(11, 1, null, 1);
		$d = $this->evaluator->evaluate($f, [11, 10, 1], $this->rules, true, $this->tz, $this->now);
		$this->assertNull($d->expiresAt);
		$this->assertSame(Decision::SKIP_NEVER, $d->skipReason);
		$this->assertFalse($d->isDueAt(PHP_INT_MAX));
	}

	public function testModifiedBasisIgnoresCreationTime(): void {
		$f = $this->file(20, $this->ts('2020-01-01'), null, $this->ts('2026-09-20 12:00'));
		$d = $this->evaluator->evaluate($f, [20, 1], $this->rules, true, $this->tz, $this->now);
		$this->assertSame($this->ts('2026-09-27 12:00'), $d->expiresAt);
	}

	public function testPersonalFilesSkippedWhenDefaultDoesNotApply(): void {
		$f = $this->file(5, 1, null, 1);
		$d = $this->evaluator->evaluate($f, [5, 1], $this->rules, false, $this->tz, $this->now);
		$this->assertSame(Decision::SKIP_PERSONAL, $d->skipReason);
		$this->assertFalse($d->isDueAt(PHP_INT_MAX));
	}

	public function testExplicitRuleAppliesEvenWhenDefaultDoesNot(): void {
		// A folder rule in a home directory applies even with the personal option turned off
		$f = $this->file(20, null, null, $this->ts('2026-09-01'));
		$d = $this->evaluator->evaluate($f, [20, 1], $this->rules, false, $this->tz, $this->now);
		$this->assertNull($d->skipReason);
		$this->assertTrue($d->isDueAt($this->ts('2026-09-25')));
	}

	public function testNoUsableDateIsNeverDue(): void {
		$f = $this->file(5, 0, 0, 0);
		$d = $this->evaluator->evaluate($f, [5, 1], $this->rules, true, $this->tz, $this->now);
		$this->assertSame(Decision::SKIP_NO_DATE, $d->skipReason);
		$this->assertFalse($d->isDueAt(PHP_INT_MAX));
	}
}
