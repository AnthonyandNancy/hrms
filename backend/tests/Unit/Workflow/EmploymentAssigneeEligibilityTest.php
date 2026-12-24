<?php

declare(strict_types=1);

namespace Tests\Unit\Workflow;

use App\Modules\People\Contracts\ApproverEmploymentDirectory;
use App\Modules\Time\Contracts\LeaveRequestReader;
use App\Modules\Workflow\Services\EmploymentAssigneeEligibility;
use App\Shared\Authorization\Contracts\AccessSubjectStateDirectory;
use App\Shared\Authorization\EmploymentRef;
use Closure;
use Tests\Fakes\FakeApproverEmploymentDirectory;
use Tests\Fakes\FakePersonEmploymentDirectory;
use Tests\TestCase;

/**
 * Eligibility decides whether an approval may be taken at all. Every branch that
 * removes eligibility, and every branch that must preserve it so that missing
 * data never locks a manager out, is pinned here.
 */
final class EmploymentAssigneeEligibilityTest extends TestCase
{
    private const USER_ID = 41;

    private const BUSINESS_DATE = '2027-03-01';

    private FakePersonEmploymentDirectory $employments;

    /** @var array<int, list<array<string, mixed>>> */
    private array $leaveRequests = [];

    /** @var list<array{employment_id: int, as_of: string|null}> */
    private array $leaveCalls = [];

    protected function setUp(): void
    {
        parent::setUp();

        $this->employments = new FakePersonEmploymentDirectory;
        $this->subject();
    }

    public function test_an_account_that_does_not_exist_is_ineligible(): void
    {
        $this->assertFalse($this->eligibility()->isEligible(999999, self::BUSINESS_DATE));
    }

    public function test_a_disabled_account_is_ineligible(): void
    {
        $this->subject(authVersion: 4, enabled: false);

        $this->assertFalse($this->eligibility()->isEligible(self::USER_ID, self::BUSINESS_DATE));
    }

    public function test_an_account_without_an_employment_link_stays_eligible(): void
    {
        $this->subject();

        $this->assertTrue(
            $this->eligibility()->isEligible(self::USER_ID, self::BUSINESS_DATE),
            'A pure management or historical account carries no employment evidence, so it cannot be denied.',
        );
    }

    public function test_an_employment_that_has_ended_is_ineligible(): void
    {
        $this->subject();
        $this->link(900, validFrom: '2020-01-01', validTo: '2027-02-28');

        $this->assertFalse($this->eligibility()->isEligible(self::USER_ID, self::BUSINESS_DATE));
    }

    public function test_an_employment_ending_on_the_business_date_is_ineligible(): void
    {
        $this->subject();
        $this->link(900, validFrom: '2020-01-01', validTo: self::BUSINESS_DATE);

        $this->assertFalse(
            $this->eligibility()->isEligible(self::USER_ID, self::BUSINESS_DATE),
            'Validity is half open, exactly as AsOfQuery::whereValidOn defines it.',
        );
    }

    public function test_an_open_ended_employment_stays_eligible(): void
    {
        $this->subject();
        $this->link(900, validFrom: '2020-01-01', validTo: '9999-12-31');

        $this->assertTrue($this->eligibility()->isEligible(self::USER_ID, self::BUSINESS_DATE));
    }

    public function test_an_employment_with_an_empty_end_date_stays_eligible(): void
    {
        $this->subject();
        $this->link(900, validFrom: '2020-01-01', validTo: '');

        $this->assertTrue(
            $this->eligibility()->isEligible(self::USER_ID, self::BUSINESS_DATE),
            'An empty end date is open ended; comparing it as a date would end every such record.',
        );
    }

    public function test_an_employment_that_has_not_started_yet_stays_eligible(): void
    {
        $this->subject();
        $this->link(900, validFrom: '2027-04-01');

        $this->assertTrue(
            $this->eligibility()->isEligible(self::USER_ID, self::BUSINESS_DATE),
            'A future start date is not evidence of termination.',
        );
    }

    public function test_one_employment_in_service_keeps_the_assignee_eligible_while_another_is_on_leave(): void
    {
        $this->subject();
        $this->link(900, validFrom: '2020-01-01');
        $this->link(901, validFrom: '2020-01-01');
        $this->approvedLeave(900, fromDate: '2027-02-20', toDate: '2027-03-20');

        $this->assertTrue($this->eligibility()->isEligible(self::USER_ID, self::BUSINESS_DATE));
    }

    public function test_every_employment_in_service_on_approved_leave_is_ineligible(): void
    {
        $this->subject();
        $this->link(900, validFrom: '2020-01-01');
        $this->approvedLeave(900, fromDate: '2027-02-20', toDate: '2027-03-20');

        $this->assertFalse($this->eligibility()->isEligible(self::USER_ID, self::BUSINESS_DATE));
    }

    public function test_consumed_leave_counts_as_absence(): void
    {
        $this->subject();
        $this->link(900, validFrom: '2020-01-01');
        $this->approvedLeave(900, fromDate: '2027-02-20', toDate: '2027-03-20', state: 'CONSUMED');

        $this->assertFalse($this->eligibility()->isEligible(self::USER_ID, self::BUSINESS_DATE));
    }

    public function test_leave_still_awaiting_approval_does_not_remove_eligibility(): void
    {
        $this->subject();
        $this->link(900, validFrom: '2020-01-01');
        $this->approvedLeave(900, fromDate: '2027-02-20', toDate: '2027-03-20', state: 'SUBMITTED');

        $this->assertTrue($this->eligibility()->isEligible(self::USER_ID, self::BUSINESS_DATE));
    }

    public function test_leave_covering_only_the_first_or_last_day_still_counts(): void
    {
        $this->subject();
        $this->link(900, validFrom: '2020-01-01');
        $this->approvedLeave(900, fromDate: self::BUSINESS_DATE, toDate: self::BUSINESS_DATE);

        $this->assertFalse($this->eligibility()->isEligible(self::USER_ID, self::BUSINESS_DATE));
    }

    public function test_an_employment_omitted_by_the_people_port_is_not_treated_as_absence(): void
    {
        $this->subject();
        $this->employments->employmentByUser[self::USER_ID] = [900];

        $this->assertTrue(
            $this->eligibility()->isEligible(self::USER_ID, self::BUSINESS_DATE),
            'An unreadable employment is not positive evidence of termination.',
        );
    }

    public function test_an_employment_with_a_null_end_date_stays_eligible(): void
    {
        $this->employments->employmentByUser[self::USER_ID] = [900];
        $this->employments->contexts[900] = new EmploymentRef(900, 1, self::USER_ID, validFrom: '2020-01-01', validTo: null);

        $this->assertTrue($this->eligibility()->isEligible(self::USER_ID, self::BUSINESS_DATE));
    }

    public function test_approved_leave_only_excludes_dates_inside_its_inclusive_interval(): void
    {
        $this->link(900, validFrom: '2020-01-01');
        $this->approvedLeave(900, fromDate: '2027-03-01', toDate: '2027-03-03');

        $this->assertTrue($this->eligibility()->isEligible(self::USER_ID, '2027-02-28'));
        $this->assertFalse($this->eligibility()->isEligible(self::USER_ID, '2027-03-01'));
        $this->assertFalse($this->eligibility()->isEligible(self::USER_ID, '2027-03-03'));
        $this->assertTrue($this->eligibility()->isEligible(self::USER_ID, '2027-03-04'));
    }

    public function test_returned_leave_does_not_remove_eligibility(): void
    {
        $this->link(900, validFrom: '2020-01-01');
        $this->approvedLeave(900, fromDate: '2027-02-20', toDate: '2027-03-20', state: 'RETURNED');

        $this->assertTrue($this->eligibility()->isEligible(self::USER_ID, self::BUSINESS_DATE));
    }

    public function test_future_employment_is_not_evidence_that_all_employments_have_ended(): void
    {
        $this->link(900, validFrom: '2020-01-01', validTo: self::BUSINESS_DATE);
        $this->link(901, validFrom: '2027-04-01');

        $this->assertTrue($this->eligibility()->isEligible(self::USER_ID, self::BUSINESS_DATE));
    }

    public function test_approved_leave_is_read_for_the_case_business_date(): void
    {
        $this->link(900, validFrom: '2020-01-01');
        $this->approvedLeave(900, fromDate: '2027-02-20', toDate: '2027-03-20');

        $this->eligibility()->isEligible(self::USER_ID, self::BUSINESS_DATE);

        $this->assertSame(
            [['employment_id' => 900, 'as_of' => self::BUSINESS_DATE]],
            $this->leaveCalls,
        );
    }

    public function test_a_workflow_approver_link_counts_as_employment_evidence(): void
    {
        $this->subject();
        $this->employments->employmentByUser[self::USER_ID] = [];
        $this->employments->contexts[900] = new EmploymentRef(
            employmentId: 900,
            personId: 1,
            userId: null,
            validFrom: '2020-01-01',
            validTo: '9999-12-31',
        );

        $approvers = new class([self::USER_ID => [900]]) implements ApproverEmploymentDirectory
        {
            /** @param array<int, list<int>> $ids */
            public function __construct(private array $ids) {}

            public function employmentIdsForApprover(int $userId, string $businessDate): array
            {
                return $this->ids[$userId] ?? [];
            }
        };

        $this->approvedLeave(900, fromDate: '2027-02-20', toDate: '2027-03-20');

        $eligibility = new EmploymentAssigneeEligibility(
            $this->subjects,
            $this->employments,
            $approvers,
            fn (): LeaveRequestReader => new class($this->leaveRequests) implements LeaveRequestReader
            {
                /**
                 * @param  array<int, list<array<string, mixed>>>  $requests
                 */
                public function __construct(private array $requests) {}

                public function forEmployment(int $employmentId, ?string $asOf = null): array
                {
                    return $this->requests[$employmentId] ?? [];
                }
            },
        );

        $this->assertFalse($eligibility->isEligible(self::USER_ID, self::BUSINESS_DATE));
    }

    private function eligibility(): EmploymentAssigneeEligibility
    {
        return new EmploymentAssigneeEligibility(
            $this->subjects,
            $this->employments,
            new FakeApproverEmploymentDirectory($this->employments),
            fn (): LeaveRequestReader => $this->recordingLeaveReader(),
        );
    }

    /**
     * Leaves are read for the case business date; every call is recorded so a
     * test can prove the date travelled.
     */
    private function recordingLeaveReader(): LeaveRequestReader
    {
        return new class($this->leaveRequests, function (int $employmentId, ?string $asOf): void {
            $this->leaveCalls[] = ['employment_id' => $employmentId, 'as_of' => $asOf];
        }) implements LeaveRequestReader
        {

            /**
             * @param  array<int, list<array<string, mixed>>>  $requests
             * @param  Closure(int, string|null): void  $record
             */
            public function __construct(private array $requests, private Closure $record) {}

            public function forEmployment(int $employmentId, ?string $asOf = null): array
            {
                ($this->record)($employmentId, $asOf);

                return $this->requests[$employmentId] ?? [];
            }
        };
    }

    private AccessSubjectStateDirectory $subjects;

    private function subject(int $authVersion = 7, bool $enabled = true): void
    {
        $this->subjects = new class(self::USER_ID, $authVersion, $enabled) implements AccessSubjectStateDirectory
        {
            public function __construct(
                private readonly int $userId,
                private readonly int $authVersion,
                private readonly bool $enabled,
            ) {}

            public function currentAuthVersion(int $userId): int
            {
                return $userId === $this->userId ? $this->authVersion : 0;
            }

            public function isEnabled(int $userId): bool
            {
                return $this->enabled;
            }
        };
    }

    private function link(int $employmentId, string $validFrom, string $validTo = '9999-12-31'): void
    {
        $this->employments->employmentByUser[self::USER_ID][] = $employmentId;
        $this->employments->contexts[$employmentId] = new EmploymentRef(
            employmentId: $employmentId,
            personId: 1,
            userId: self::USER_ID,
            validFrom: $validFrom,
            validTo: $validTo,
        );
    }

    private function approvedLeave(int $employmentId, string $fromDate, string $toDate, string $state = 'APPROVED'): void
    {
        $this->leaveRequests[$employmentId][] = [
            'employment_id' => $employmentId,
            'fromDate' => $fromDate,
            'toDate' => $toDate,
            'state' => $state,
        ];
    }
}
