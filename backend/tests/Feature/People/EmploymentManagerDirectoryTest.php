<?php

declare(strict_types=1);

namespace Tests\Feature\People;

use App\Modules\People\Authorization\EloquentEmploymentManagerDirectory;
use App\Modules\People\Models\Assignment;
use App\Modules\People\Models\Employment;
use App\Modules\People\Models\EmploymentUserLink;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\PeopleTestCase;

final class EmploymentManagerDirectoryTest extends PeopleTestCase
{
    public function test_manager_directory_returns_every_valid_link_without_reading_iam(): void
    {
        [$subject, $manager] = $this->managerLine();
        $scenario = $this->scenario();
        $scenario->userLink(901, $manager);
        $scenario->userLink(903, $manager);
        $scenario->userLink(902, $manager, '2026-01-01', '2026-11-23');
        $scenario->userLink(904, $manager, '2026-11-24');
        DB::enableQueryLog();
        DB::flushQueryLog();

        $ids = app(EloquentEmploymentManagerDirectory::class)
            ->managerUserIdsForEmployment((int) $subject->id, '2026-11-23');

        $queries = DB::getQueryLog();
        DB::disableQueryLog();
        $this->assertSame([901, 903], $ids);
        foreach ($queries as $query) {
            $this->assertDoesNotMatchRegularExpression('/\b(users|user_roles|authority_bindings)\b/i', $query['query']);
        }
        $this->assertSame(901, app(EloquentEmploymentManagerDirectory::class)
            ->managerUserIdForEmployment((int) $subject->id, '2026-11-23'));
    }

    #[DataProvider('invalidManagerAssignments')]
    public function test_manager_assignment_must_be_valid_on_the_subject_business_date(string $from, string $to): void
    {
        [$subject, $managerAssignment] = $this->managerLineWithAssignment();
        $managerAssignment->forceFill(['valid_from' => $from, 'valid_to' => $to])->save();

        $this->assertNull(app(EloquentEmploymentManagerDirectory::class)
            ->managerUserIdForEmployment((int) $subject->id, '2026-11-23'));
    }

    public function test_a_secondary_assignment_cannot_replace_a_missing_primary_approval_line(): void
    {
        [$subject] = $this->managerLineWithAssignment();
        Assignment::query()->where('employment_id', $subject->id)
            ->update(['is_primary' => false, 'assignment_type' => 'SECONDMENT']);

        $this->assertNull(app(EloquentEmploymentManagerDirectory::class)
            ->managerUserIdForEmployment((int) $subject->id, '2026-11-23'));
    }

    /** @return iterable<string, array{string, string}> */
    public static function invalidManagerAssignments(): iterable
    {
        yield 'ended at business date' => ['2026-01-01', '2026-11-23'];
        yield 'starts after business date' => ['2026-11-24', '9999-12-31'];
    }

    /** @return array{Employment, Employment} */
    private function managerLine(): array
    {
        [$subject, $assignment] = $this->managerLineWithAssignment();
        EmploymentUserLink::query()->where('employment_id', $assignment->employment_id)->delete();

        return [$subject, Employment::query()->findOrFail($assignment->employment_id)];
    }

    /** @return array{Employment, Assignment} */
    private function managerLineWithAssignment(): array
    {
        $scenario = $this->scenario();
        $org = $scenario->orgUnit('SYN-MANAGER-UNIT');
        $manager = $scenario->employment($scenario->person(), 'SYN-MANAGER');
        $managerAssignment = $scenario->assignment($manager, $org);
        $scenario->userLink(901, $manager);
        $subject = $scenario->employment($scenario->person(), 'SYN-SUBJECT');
        $scenario->assignment($subject, $org, ['manager_assignment_id' => $managerAssignment->id]);

        return [$subject, $managerAssignment];
    }
}
