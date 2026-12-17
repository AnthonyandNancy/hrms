<?php

declare(strict_types=1);

namespace App\Modules\IAM\Authorization;

use App\Shared\Authorization\AnchorType;
use App\Shared\Authorization\CapabilityWildcard;
use App\Shared\Authorization\FieldProfile;

/**
 * Fifteen code-owned role templates. Each template expands to authority
 * bindings only; assigning a role never creates a direct capability bypass.
 */
final class RoleTemplateCatalog
{
    /** @var list<RoleTemplate>|null */
    private static ?array $templates = null;

    /**
     * @return list<RoleTemplate>
     */
    public static function templates(): array
    {
        return self::$templates ??= self::build();
    }

    private const ROLE_CODE_PATTERN = '/^[A-Z][A-Z0-9_]{2,63}$/';

    public static function validateCode(string $code): bool
    {
        if (preg_match(self::ROLE_CODE_PATTERN, $code) !== 1) {
            return false;
        }

        // Codes are structural role names. Person and department names are
        // data, never role identifiers; the shape check rejects free text.
        return ! str_contains($code, ' ');
    }

    public static function find(string $code): ?RoleTemplate
    {
        foreach (self::templates() as $template) {
            if ($template->code === $code) {
                return $template;
            }
        }

        return null;
    }

    /**
     * @return list<RoleTemplate>
     */
    private static function build(): array
    {
        $le = AnchorType::COMPANY;
        $sub = AnchorType::ORG_SUBTREE;
        $self = AnchorType::SELF;
        $managed = AnchorType::MANAGED;
        $case = AnchorType::CASE;
        $run = AnchorType::PAYROLL_RUN;

        $grant = static fn (string $role, string $capability, AnchorType $anchor, FieldProfile $profile): RoleGrant => new RoleGrant($role, $capability, $anchor, $profile);

        $templates = [
            new RoleTemplate('SUPER_ADMIN', '超级管理员', '在法定实体范围内拥有完整管理权限，授权需设定时限并定期复核。', [
                $grant('SUPER_ADMIN', CapabilityWildcard::WILDCARD, $le, FieldProfile::P3_RESTRICTED),
            ]),
            new RoleTemplate('SYSTEM_ADMIN', '系统管理员', '管理页面、权限、角色、用户、审计与系统设置，普通角色权限需明确授予。', [
                $grant('SYSTEM_ADMIN', 'iam.page.read', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.page.create', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.page.update', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.page.delete', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.page.publish', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.page.disable', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.page.sync', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.page.bind-permission', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.permission.read', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.permission.create', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.permission.update', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.permission.retire', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.permission.activate', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.role.read', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.role.create', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.role.update', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.role.delete', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.role.copy', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.role.authorize', $le, FieldProfile::P2_SENSITIVE),
                $grant('SYSTEM_ADMIN', 'iam.role.assign-users', $le, FieldProfile::P2_SENSITIVE),
                $grant('SYSTEM_ADMIN', 'iam.user.read', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.user.create', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.user.update', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.user.disable', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.user.reset-password', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.user.assign-roles', $le, FieldProfile::P2_SENSITIVE),
                $grant('SYSTEM_ADMIN', 'iam.user.revoke-session', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.audit.read', $le, FieldProfile::P2_SENSITIVE),
                $grant('SYSTEM_ADMIN', 'iam.audit.export', $le, FieldProfile::P2_SENSITIVE),
                // Transitional coarse capabilities still required by the
                // generated 147-action contract until Step 15 remaps it.
                $grant('SYSTEM_ADMIN', 'iam.user.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.role.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.binding.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.menu.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'iam.scope.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('SYSTEM_ADMIN', 'iam.field.manage', $le, FieldProfile::P2_SENSITIVE),
                // Settings governance remains explicit and never becomes a P3
                // or payroll wildcard.
                $grant('SYSTEM_ADMIN', 'platform.settings.read', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'system.settings.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('SYSTEM_ADMIN', 'system.dictionary.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'system.parameter.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('SYSTEM_ADMIN', 'platform.feature.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'time.calendar.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('SYSTEM_ADMIN', 'platform.import.job.manage', $le, FieldProfile::P2_SENSITIVE),
            ]),
            new RoleTemplate('HR_ADMIN', '人力资源管理员', '管理人事数据和组织架构，执行人力资源政策。', [
                $grant('HR_ADMIN', 'people.employee.read', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'people.employee.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'people.assignment.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'people.contract.read', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'people.contract.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'people.contract.delete', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'people.contract.restore', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'people.employee.archive', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'people.employee.restore', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'org.unit.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'org.unit.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'org.tree.read', $le, FieldProfile::P0_PUBLIC),
                $grant('HR_ADMIN', 'org.position.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'org.position.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'org.position.export', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'org.unit.export', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'people.employee.export', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'people.contract.export', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'people.document.download', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'workflow.template.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'iam.permission.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'iam.menu.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'iam.scope.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'iam.field.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'time.calendar.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'time.overtime.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'time.overtime.request', $le, FieldProfile::P0_PUBLIC),
                $grant('HR_ADMIN', 'time.overtime.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'time.overtime.confirm', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'time.travel.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'time.travel.request', $le, FieldProfile::P0_PUBLIC),
                $grant('HR_ADMIN', 'time.travel.approve', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'time.travel.expense', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'performance.calibration.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'performance.report.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'recruitment.requisition.export', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'engagement.notice.publish', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'engagement.notice.export', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'notification.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'notification.template.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'notification.delivery.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'benefit.read', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'benefit.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'reporting.report.read', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'reporting.definition.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'reporting.subscription.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'reporting.export.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'platform.settings.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'system.settings.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'workflow.case.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'workflow.case.create', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'workflow.case.decide', $case, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'time.attendance.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'time.attendance.export', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'time.attendance.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'time.punch.import', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'time.attendance.correct.request', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'time.leave.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'time.leave.ledger.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'time.leave.type.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'time.leave.policy.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'time.leave.policy.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'time.leave.request.on-behalf', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'time.leave.admin', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'time.calendar.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'time.shift.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'iam.user.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'iam.user.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'iam.user.create', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'iam.user.update', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'iam.user.disable', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'iam.user.reset-password', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'iam.user.assign-roles', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'iam.user.revoke-session', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'lifecycle.case.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'recruitment.requisition.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'recruitment.requisition.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'recruitment.board.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'recruitment.budget.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'recruitment.candidate.read', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'recruitment.candidate.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'recruitment.interview.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'recruitment.offer.manage', $le, FieldProfile::P3_RESTRICTED),
                $grant('HR_ADMIN', 'recruitment.offer.accept', $le, FieldProfile::P3_RESTRICTED),
                $grant('HR_ADMIN', 'performance.cycle.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'performance.cycle.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'performance.review.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'performance.review.submit', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'performance.appeal.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'training.program.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'training.program.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'training.session.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'training.enrollment.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'training.completion.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'training.report.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'lifecycle.onboarding.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'lifecycle.probation.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'lifecycle.transfer.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'lifecycle.terms.manage', $le, FieldProfile::P3_RESTRICTED),
                $grant('HR_ADMIN', 'lifecycle.offboard.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'lifecycle.contract.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'lifecycle.rehire.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'lifecycle.checklist.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'reporting.dashboard.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'engagement.notice.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'engagement.notice.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'reporting.export', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'org.position.qualification.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'org.position.grade.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'org.position.staff.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'lifecycle.secondment.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'people.document.read', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'people.contract.template.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'people.contract.amend', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'people.contract.terminate', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'time.attendance.rule.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'time.timeoff.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'time.travel.policy.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'time.travel.policy.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'time.travel.expense.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'performance.indicator.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'performance.goal.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'performance.feedback.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'performance.result.publish', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'recruitment.candidate.import', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'recruitment.talent-pool.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'recruitment.candidate.convert', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'training.plan.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'training.record.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'platform.import.job.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'people.employee.import', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'org.unit.import', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'org.position.import', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'people.contract.import', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'time.attendance.import', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_ADMIN', 'time.leave.import', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_ADMIN', 'benefit.import', $le, FieldProfile::P2_SENSITIVE),
            ]),
            new RoleTemplate('ONBOARDING_CLERK', '入职经办人', '在公司范围内登记员工入职、维护员工基本资料并查看本人发起的审批进度。', [
                $grant('ONBOARDING_CLERK', 'people.employee.read', $le, FieldProfile::P1_INTERNAL),
                $grant('ONBOARDING_CLERK', 'people.employee.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('ONBOARDING_CLERK', 'lifecycle.onboarding.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('ONBOARDING_CLERK', 'org.tree.read', $le, FieldProfile::P0_PUBLIC),
                $grant('ONBOARDING_CLERK', 'org.unit.read', $le, FieldProfile::P1_INTERNAL),
                $grant('ONBOARDING_CLERK', 'org.position.read', $le, FieldProfile::P1_INTERNAL),
                $grant('ONBOARDING_CLERK', 'workflow.case.read', $le, FieldProfile::P1_INTERNAL),
            ]),
            new RoleTemplate('HR_SPECIALIST', '人事专员', '维护员工资料、任职关系和劳动合同。', [
                $grant('HR_SPECIALIST', 'people.employee.read', $sub, FieldProfile::P2_SENSITIVE),
                $grant('HR_SPECIALIST', 'people.employee.manage', $sub, FieldProfile::P2_SENSITIVE),
                $grant('HR_SPECIALIST', 'people.employee.archive', $sub, FieldProfile::P2_SENSITIVE),
                $grant('HR_SPECIALIST', 'people.assignment.manage', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'people.contract.read', $sub, FieldProfile::P2_SENSITIVE),
                $grant('HR_SPECIALIST', 'people.contract.manage', $sub, FieldProfile::P2_SENSITIVE),
                $grant('HR_SPECIALIST', 'org.unit.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'org.tree.read', $sub, FieldProfile::P0_PUBLIC),
                $grant('HR_SPECIALIST', 'org.position.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'org.position.manage', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'people.employee.export', $sub, FieldProfile::P2_SENSITIVE),
                $grant('HR_SPECIALIST', 'people.contract.export', $sub, FieldProfile::P2_SENSITIVE),
                $grant('HR_SPECIALIST', 'people.document.download', $sub, FieldProfile::P2_SENSITIVE),
                $grant('HR_SPECIALIST', 'time.overtime.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'time.overtime.request', $sub, FieldProfile::P0_PUBLIC),
                $grant('HR_SPECIALIST', 'time.overtime.manage', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'time.travel.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'time.travel.request', $sub, FieldProfile::P0_PUBLIC),
                $grant('HR_SPECIALIST', 'time.travel.approve', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'time.travel.expense', $sub, FieldProfile::P2_SENSITIVE),
                $grant('HR_SPECIALIST', 'notification.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'platform.settings.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'reporting.report.read', $sub, FieldProfile::P2_SENSITIVE),
                $grant('HR_SPECIALIST', 'reporting.definition.manage', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'reporting.subscription.manage', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'workflow.case.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'workflow.case.create', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'workflow.case.decide', $case, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'lifecycle.case.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'lifecycle.onboarding.manage', $sub, FieldProfile::P2_SENSITIVE),
                $grant('HR_SPECIALIST', 'lifecycle.probation.manage', $sub, FieldProfile::P2_SENSITIVE),
                $grant('HR_SPECIALIST', 'lifecycle.transfer.manage', $sub, FieldProfile::P2_SENSITIVE),
                $grant('HR_SPECIALIST', 'lifecycle.terms.manage', $sub, FieldProfile::P3_RESTRICTED),
                $grant('HR_SPECIALIST', 'lifecycle.offboard.manage', $sub, FieldProfile::P2_SENSITIVE),
                $grant('HR_SPECIALIST', 'lifecycle.contract.manage', $sub, FieldProfile::P2_SENSITIVE),
                $grant('HR_SPECIALIST', 'lifecycle.rehire.manage', $sub, FieldProfile::P2_SENSITIVE),
                $grant('HR_SPECIALIST', 'lifecycle.checklist.manage', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'time.leave.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'time.attendance.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'time.leave.ledger.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'time.leave.type.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'time.leave.policy.read', $le, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'time.leave.policy.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('HR_SPECIALIST', 'time.leave.request.on-behalf', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'time.calendar.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'time.shift.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'reporting.dashboard.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'org.position.qualification.manage', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'org.position.staff.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'lifecycle.secondment.manage', $sub, FieldProfile::P2_SENSITIVE),
                $grant('HR_SPECIALIST', 'people.document.read', $sub, FieldProfile::P2_SENSITIVE),
                $grant('HR_SPECIALIST', 'people.contract.amend', $sub, FieldProfile::P2_SENSITIVE),
                $grant('HR_SPECIALIST', 'time.travel.expense.manage', $sub, FieldProfile::P2_SENSITIVE),
                $grant('HR_SPECIALIST', 'platform.import.job.manage', $sub, FieldProfile::P2_SENSITIVE),
                $grant('HR_SPECIALIST', 'people.employee.import', $sub, FieldProfile::P2_SENSITIVE),
                $grant('HR_SPECIALIST', 'org.unit.import', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'org.position.import', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'people.contract.import', $sub, FieldProfile::P2_SENSITIVE),
                $grant('HR_SPECIALIST', 'time.attendance.import', $sub, FieldProfile::P1_INTERNAL),
                $grant('HR_SPECIALIST', 'time.leave.import', $sub, FieldProfile::P2_SENSITIVE),
            ]),
            new RoleTemplate('RECRUITER', '招聘专员', '跟进招聘流程与候选人事项。', [
                $grant('RECRUITER', 'talent.recruitment.manage', $sub, FieldProfile::P2_SENSITIVE),
                $grant('RECRUITER', 'recruitment.requisition.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('RECRUITER', 'recruitment.requisition.manage', $sub, FieldProfile::P2_SENSITIVE),
                $grant('RECRUITER', 'recruitment.board.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('RECRUITER', 'recruitment.budget.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('RECRUITER', 'recruitment.candidate.read', $sub, FieldProfile::P2_SENSITIVE),
                $grant('RECRUITER', 'recruitment.candidate.manage', $sub, FieldProfile::P2_SENSITIVE),
                $grant('RECRUITER', 'recruitment.interview.manage', $sub, FieldProfile::P1_INTERNAL),
                $grant('RECRUITER', 'recruitment.offer.manage', $sub, FieldProfile::P3_RESTRICTED),
                $grant('RECRUITER', 'recruitment.offer.accept', $sub, FieldProfile::P3_RESTRICTED),
                $grant('RECRUITER', 'lifecycle.case.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('RECRUITER', 'lifecycle.onboarding.manage', $sub, FieldProfile::P2_SENSITIVE),
                $grant('RECRUITER', 'workflow.case.read', $case, FieldProfile::P1_INTERNAL),
                $grant('RECRUITER', 'workflow.case.create', $sub, FieldProfile::P1_INTERNAL),
                $grant('RECRUITER', 'people.employee.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('RECRUITER', 'org.tree.read', $sub, FieldProfile::P0_PUBLIC),
                $grant('RECRUITER', 'org.unit.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('RECRUITER', 'recruitment.requisition.export', $sub, FieldProfile::P1_INTERNAL),
                $grant('RECRUITER', 'people.document.download', $sub, FieldProfile::P2_SENSITIVE),
                $grant('RECRUITER', 'notification.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('RECRUITER', 'reporting.report.read', $sub, FieldProfile::P2_SENSITIVE),
                $grant('RECRUITER', 'reporting.dashboard.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('RECRUITER', 'recruitment.candidate.import', $sub, FieldProfile::P2_SENSITIVE),
                $grant('RECRUITER', 'recruitment.evaluation.manage', $sub, FieldProfile::P2_SENSITIVE),
                $grant('RECRUITER', 'recruitment.communication.manage', $sub, FieldProfile::P2_SENSITIVE),
                $grant('RECRUITER', 'recruitment.talent-pool.manage', $sub, FieldProfile::P2_SENSITIVE),
                $grant('RECRUITER', 'recruitment.candidate.convert', $sub, FieldProfile::P2_SENSITIVE),
                $grant('RECRUITER', 'platform.import.job.manage', $sub, FieldProfile::P2_SENSITIVE),
            ]),
            new RoleTemplate('PAYROLL_SPECIALIST', '薪资专员', '准备薪资批次并读取薪资基础数据。审批与发布由薪资审批人负责。', [
                $grant('PAYROLL_SPECIALIST', 'payroll.run.read', $run, FieldProfile::P2_SENSITIVE),
                $grant('PAYROLL_SPECIALIST', 'payroll.run.prepare', $run, FieldProfile::P2_SENSITIVE),
                $grant('PAYROLL_SPECIALIST', 'payroll.configuration.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('PAYROLL_SPECIALIST', 'payroll.payslip.read', $run, FieldProfile::P3_RESTRICTED),
                $grant('PAYROLL_SPECIALIST', 'payroll.export', $run, FieldProfile::P3_RESTRICTED),
                $grant('PAYROLL_SPECIALIST', 'payroll.parameters.read', $le, FieldProfile::P2_SENSITIVE),
                $grant('PAYROLL_SPECIALIST', 'payroll.run.correct', $run, FieldProfile::P2_SENSITIVE),
                $grant('PAYROLL_SPECIALIST', 'people.contract.read', $le, FieldProfile::P2_SENSITIVE),
                $grant('PAYROLL_SPECIALIST', 'people.employee.read', $le, FieldProfile::P1_INTERNAL),
                $grant('PAYROLL_SPECIALIST', 'reporting.dashboard.read', $le, FieldProfile::P1_INTERNAL),
                $grant('PAYROLL_SPECIALIST', 'reporting.report.read', $le, FieldProfile::P2_SENSITIVE),
                $grant('PAYROLL_SPECIALIST', 'notification.read', $le, FieldProfile::P1_INTERNAL),
                $grant('PAYROLL_SPECIALIST', 'payroll.compensation.read', $le, FieldProfile::P2_SENSITIVE),
                $grant('PAYROLL_SPECIALIST', 'payroll.compensation.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('PAYROLL_SPECIALIST', 'time.overtime.read', $le, FieldProfile::P1_INTERNAL),
                $grant('PAYROLL_SPECIALIST', 'time.overtime.settle', $run, FieldProfile::P2_SENSITIVE),
                $grant('PAYROLL_SPECIALIST', 'time.timeoff.read', $le, FieldProfile::P1_INTERNAL),
                $grant('PAYROLL_SPECIALIST', 'platform.import.job.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('PAYROLL_SPECIALIST', 'payroll.compensation.import', $le, FieldProfile::P3_RESTRICTED),
                $grant('PAYROLL_SPECIALIST', 'benefit.import', $le, FieldProfile::P2_SENSITIVE),
            ]),
            new RoleTemplate('PAYROLL_APPROVER', '薪资审批人', '复核、审批、发布和关闭薪资批次。准备工作由薪资专员负责。', [
                $grant('PAYROLL_APPROVER', 'payroll.run.read', $run, FieldProfile::P2_SENSITIVE),
                $grant('PAYROLL_APPROVER', 'payroll.configuration.publish', $le, FieldProfile::P2_SENSITIVE),
                $grant('PAYROLL_APPROVER', 'payroll.run.review', $run, FieldProfile::P2_SENSITIVE),
                $grant('PAYROLL_APPROVER', 'payroll.run.approve', $run, FieldProfile::P2_SENSITIVE),
                $grant('PAYROLL_APPROVER', 'payroll.run.publish', $run, FieldProfile::P2_SENSITIVE),
                $grant('PAYROLL_APPROVER', 'payroll.run.close', $run, FieldProfile::P2_SENSITIVE),
                $grant('PAYROLL_APPROVER', 'payroll.payslip.read', $run, FieldProfile::P3_RESTRICTED),
                $grant('PAYROLL_APPROVER', 'payroll.parameters.read', $le, FieldProfile::P2_SENSITIVE),
                $grant('PAYROLL_APPROVER', 'people.employee.read', $le, FieldProfile::P1_INTERNAL),
                $grant('PAYROLL_APPROVER', 'reporting.dashboard.read', $le, FieldProfile::P1_INTERNAL),
                $grant('PAYROLL_APPROVER', 'reporting.report.read', $le, FieldProfile::P2_SENSITIVE),
                $grant('PAYROLL_APPROVER', 'notification.read', $le, FieldProfile::P1_INTERNAL),
                $grant('PAYROLL_APPROVER', 'payroll.compensation.read', $le, FieldProfile::P2_SENSITIVE),
                $grant('PAYROLL_APPROVER', 'payroll.salary-adjustment.manage', $le, FieldProfile::P2_SENSITIVE),
            ]),
            new RoleTemplate('ATTENDANCE_SPECIALIST', '考勤专员', '处理考勤更正并管理休假账户。', [
                $grant('ATTENDANCE_SPECIALIST', 'time.attendance.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'time.attendance.export', $sub, FieldProfile::P2_SENSITIVE),
                $grant('ATTENDANCE_SPECIALIST', 'time.attendance.manage', $sub, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'time.leave.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'time.leave.admin', $sub, FieldProfile::P2_SENSITIVE),
                $grant('ATTENDANCE_SPECIALIST', 'time.punch.import', $sub, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'time.attendance.correct.request', $sub, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'time.calendar.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'time.shift.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'time.leave.ledger.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'time.leave.type.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'time.leave.policy.read', $le, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'time.leave.policy.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('ATTENDANCE_SPECIALIST', 'people.employee.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'org.tree.read', $sub, FieldProfile::P0_PUBLIC),
                $grant('ATTENDANCE_SPECIALIST', 'reporting.dashboard.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'time.overtime.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'time.overtime.request', $sub, FieldProfile::P0_PUBLIC),
                $grant('ATTENDANCE_SPECIALIST', 'time.overtime.manage', $sub, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'time.travel.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'time.travel.request', $sub, FieldProfile::P0_PUBLIC),
                $grant('ATTENDANCE_SPECIALIST', 'time.travel.approve', $sub, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'time.travel.expense', $sub, FieldProfile::P2_SENSITIVE),
                $grant('ATTENDANCE_SPECIALIST', 'time.calendar.manage', $sub, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'people.document.download', $sub, FieldProfile::P2_SENSITIVE),
                $grant('ATTENDANCE_SPECIALIST', 'reporting.report.read', $sub, FieldProfile::P2_SENSITIVE),
                $grant('ATTENDANCE_SPECIALIST', 'notification.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'platform.settings.read', $le, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'time.attendance.rule.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'time.attendance.rule.manage', $sub, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'time.shift.schedule.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'time.shift.schedule.manage', $sub, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'time.attendance.device.read', $le, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'time.overtime.confirm', $sub, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'time.attendance.reopen', $sub, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'platform.import.job.manage', $sub, FieldProfile::P2_SENSITIVE),
                $grant('ATTENDANCE_SPECIALIST', 'time.attendance.import', $sub, FieldProfile::P1_INTERNAL),
                $grant('ATTENDANCE_SPECIALIST', 'time.leave.import', $sub, FieldProfile::P2_SENSITIVE),
            ]),
            new RoleTemplate('LINE_MANAGER', '直属主管', '处理团队审批，查看团队考勤与看板。', [
                $grant('LINE_MANAGER', 'workflow.case.read', $managed, FieldProfile::P1_INTERNAL),
                $grant('LINE_MANAGER', 'workflow.case.decide', $managed, FieldProfile::P1_INTERNAL),
                $grant('LINE_MANAGER', 'performance.cycle.read', $managed, FieldProfile::P1_INTERNAL),
                $grant('LINE_MANAGER', 'performance.review.manage', $managed, FieldProfile::P2_SENSITIVE),
                $grant('LINE_MANAGER', 'performance.review.submit', $managed, FieldProfile::P2_SENSITIVE),
                $grant('LINE_MANAGER', 'training.report.read', $managed, FieldProfile::P1_INTERNAL),
                $grant('LINE_MANAGER', 'time.attendance.read', $managed, FieldProfile::P1_INTERNAL),
                $grant('LINE_MANAGER', 'time.leave.read', $managed, FieldProfile::P1_INTERNAL),
                $grant('LINE_MANAGER', 'time.leave.ledger.read', $managed, FieldProfile::P1_INTERNAL),
                $grant('LINE_MANAGER', 'time.attendance.correct.request', $managed, FieldProfile::P1_INTERNAL),
                $grant('LINE_MANAGER', 'people.employee.read', $managed, FieldProfile::P1_INTERNAL),
                $grant('LINE_MANAGER', 'lifecycle.case.read', $managed, FieldProfile::P1_INTERNAL),
                $grant('LINE_MANAGER', 'lifecycle.probation.manage', $managed, FieldProfile::P2_SENSITIVE),
                $grant('LINE_MANAGER', 'lifecycle.transfer.manage', $managed, FieldProfile::P2_SENSITIVE),
                $grant('LINE_MANAGER', 'org.tree.read', $managed, FieldProfile::P0_PUBLIC),
                // Notices are company-wide communication: every employed
                // person must be able to read them, not only HR and staff.
                $grant('LINE_MANAGER', 'engagement.notice.read', $managed, FieldProfile::P1_INTERNAL),
                $grant('LINE_MANAGER', 'reporting.dashboard.read', $managed, FieldProfile::P1_INTERNAL),
                $grant('LINE_MANAGER', 'time.overtime.read', $managed, FieldProfile::P1_INTERNAL),
                $grant('LINE_MANAGER', 'time.overtime.request', $managed, FieldProfile::P0_PUBLIC),
                $grant('LINE_MANAGER', 'time.travel.read', $managed, FieldProfile::P1_INTERNAL),
                $grant('LINE_MANAGER', 'time.travel.request', $managed, FieldProfile::P0_PUBLIC),
                $grant('LINE_MANAGER', 'time.travel.expense', $managed, FieldProfile::P2_SENSITIVE),
                $grant('LINE_MANAGER', 'reporting.report.read', $managed, FieldProfile::P2_SENSITIVE),
                $grant('LINE_MANAGER', 'notification.read', $managed, FieldProfile::P1_INTERNAL),
                $grant('LINE_MANAGER', 'org.position.staff.read', $managed, FieldProfile::P1_INTERNAL),
                $grant('LINE_MANAGER', 'time.shift.schedule.read', $managed, FieldProfile::P1_INTERNAL),
                $grant('LINE_MANAGER', 'time.overtime.confirm', $managed, FieldProfile::P1_INTERNAL),
                $grant('LINE_MANAGER', 'time.timeoff.read', $managed, FieldProfile::P1_INTERNAL),
                $grant('LINE_MANAGER', 'time.travel.approve', $managed, FieldProfile::P1_INTERNAL),
                $grant('LINE_MANAGER', 'performance.goal.manage', $managed, FieldProfile::P2_SENSITIVE),
                $grant('LINE_MANAGER', 'performance.feedback.manage', $managed, FieldProfile::P2_SENSITIVE),
                $grant('LINE_MANAGER', 'recruitment.evaluation.manage', $managed, FieldProfile::P2_SENSITIVE),
                $grant('LINE_MANAGER', 'training.feedback.manage', $managed, FieldProfile::P1_INTERNAL),
            ]),
            new RoleTemplate('EMPLOYEE', '员工账号安全角色', '用于有登录需求的员工账号，仅授予账号安全相关权限。', [
                // Intrinsic iam.session.manage is appended below for every
                // template. /workspace and /account are the only pages that
                // remain assigned to this template; business pages are
                // management surfaces requiring an explicit management role.
            ]),
            new RoleTemplate('AUDITOR', '审计员', '只读查看审计证据与组织信息。', [
                $grant('AUDITOR', 'iam.audit.read', $le, FieldProfile::P2_SENSITIVE),
                $grant('AUDITOR', 'iam.user.read', $le, FieldProfile::P1_INTERNAL),
                $grant('AUDITOR', 'org.tree.read', $le, FieldProfile::P0_PUBLIC),
                $grant('AUDITOR', 'reporting.dashboard.read', $le, FieldProfile::P1_INTERNAL),
                $grant('AUDITOR', 'iam.permission.read', $le, FieldProfile::P1_INTERNAL),
                $grant('AUDITOR', 'reporting.report.read', $le, FieldProfile::P2_SENSITIVE),
                $grant('AUDITOR', 'notification.read', $le, FieldProfile::P1_INTERNAL),
            ]),
            new RoleTemplate('TRAINING_ADMIN', '培训管理员', '管理培训项目、场次、报名、完成记录与报表。', [
                $grant('TRAINING_ADMIN', 'training.program.read', $le, FieldProfile::P1_INTERNAL),
                $grant('TRAINING_ADMIN', 'training.program.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('TRAINING_ADMIN', 'training.session.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('TRAINING_ADMIN', 'training.enrollment.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('TRAINING_ADMIN', 'training.completion.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('TRAINING_ADMIN', 'training.report.read', $le, FieldProfile::P1_INTERNAL),
                $grant('TRAINING_ADMIN', 'people.employee.read', $le, FieldProfile::P1_INTERNAL),
                $grant('TRAINING_ADMIN', 'org.tree.read', $le, FieldProfile::P0_PUBLIC),
                $grant('TRAINING_ADMIN', 'reporting.report.read', $le, FieldProfile::P2_SENSITIVE),
                $grant('TRAINING_ADMIN', 'notification.read', $le, FieldProfile::P1_INTERNAL),
                $grant('TRAINING_ADMIN', 'performance.indicator.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('TRAINING_ADMIN', 'training.plan.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('TRAINING_ADMIN', 'training.course.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('TRAINING_ADMIN', 'training.checkin.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('TRAINING_ADMIN', 'training.exam.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('TRAINING_ADMIN', 'training.feedback.manage', $le, FieldProfile::P1_INTERNAL),
                $grant('TRAINING_ADMIN', 'training.record.read', $le, FieldProfile::P1_INTERNAL),
            ]),
            new RoleTemplate('BENEFITS_ADMIN', '福利管理员', '维护法定基数方案、福利方案、月度变动与福利台账。', [
                $grant('BENEFITS_ADMIN', 'benefit.read', $le, FieldProfile::P2_SENSITIVE),
                $grant('BENEFITS_ADMIN', 'benefit.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('BENEFITS_ADMIN', 'payroll.parameters.read', $le, FieldProfile::P2_SENSITIVE),
                $grant('BENEFITS_ADMIN', 'people.employee.read', $le, FieldProfile::P1_INTERNAL),
                $grant('BENEFITS_ADMIN', 'org.tree.read', $le, FieldProfile::P0_PUBLIC),
                $grant('BENEFITS_ADMIN', 'reporting.report.read', $le, FieldProfile::P2_SENSITIVE),
                $grant('BENEFITS_ADMIN', 'notification.read', $le, FieldProfile::P1_INTERNAL),
                $grant('BENEFITS_ADMIN', 'platform.import.job.manage', $le, FieldProfile::P2_SENSITIVE),
                $grant('BENEFITS_ADMIN', 'benefit.import', $le, FieldProfile::P2_SENSITIVE),
            ]),
            new RoleTemplate('REPORT_VIEWER', '报表查看员', '按授权部门范围和字段档位查看并导出报表。', [
                $grant('REPORT_VIEWER', 'reporting.dashboard.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('REPORT_VIEWER', 'reporting.export', $sub, FieldProfile::P2_SENSITIVE),
                $grant('REPORT_VIEWER', 'reporting.export.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('REPORT_VIEWER', 'reporting.report.read', $sub, FieldProfile::P2_SENSITIVE),
                $grant('REPORT_VIEWER', 'org.tree.read', $sub, FieldProfile::P0_PUBLIC),
                $grant('REPORT_VIEWER', 'people.employee.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('REPORT_VIEWER', 'notification.read', $sub, FieldProfile::P1_INTERNAL),
                $grant('REPORT_VIEWER', 'reporting.definition.manage', $sub, FieldProfile::P1_INTERNAL),
            ]),
        ];

        // Every authenticated principal needs to read its own session, /me
        // projection and workspace shell, and to manage its own MFA factors and
        // sessions. Without iam.session.manage the SPA cannot even resolve the
        // caller, so the role can never reach any of its other pages. SELF is
        // the narrowest anchor and grants no authority over other users.
        $templates = array_map(static function (RoleTemplate $template) use ($grant, $self): RoleTemplate {
            foreach ($template->grants as $existing) {
                // Wildcard templates already cover every capability; adding a
                // concrete grant would weaken the auditable "wildcard only"
                // baseline asserted by CapabilityCatalogTest.
                if ($existing->capabilityCode === 'iam.session.manage'
                    || $existing->capabilityCode === CapabilityWildcard::WILDCARD) {
                    return $template;
                }
            }

            return new RoleTemplate($template->code, $template->name, $template->purpose, [
                ...$template->grants,
                $grant($template->code, 'iam.session.manage', $self, FieldProfile::P0_PUBLIC),
            ]);
        }, $templates);

        foreach ($templates as $template) {
            array_map(static function (RoleGrant $grant) use ($template): void {
                if ($grant->roleCode !== $template->code) {
                    throw new \LogicException("Role grant {$grant->capabilityCode} is attached to the wrong template.");
                }
            }, $template->grants);
        }

        return $templates;
    }
}
