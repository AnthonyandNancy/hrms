<?php

declare(strict_types=1);

use App\Modules\IAM\Models\IamCatalogRevision;
use App\Modules\IAM\Models\MfaFactor;
use App\Modules\IAM\Models\User;
use App\Modules\IAM\Services\PasswordHasher;
use App\Modules\IAM\Services\RoleAdminService;
use App\Modules\IAM\Services\RoleAuthorizationService;
use App\Modules\IAM\Services\UserRoleBindingService;
use App\Shared\Time\Clock;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;

require __DIR__.'/../../../vendor/autoload.php';
$app = require __DIR__.'/../../../bootstrap/app.php';
$app->make(Kernel::class)->bootstrap();

if (DB::connection()->getDriverName() !== 'mysql'
    || ! preg_match('/^v27_iam_browser_[a-f0-9]{16,32}$/D', DB::connection()->getDatabaseName())) {
    throw new RuntimeException('Browser fixture requires a run-scoped MySQL schema from the browser runner.');
}

$database = DB::selectOne('SELECT DATABASE() AS name, VERSION() AS version, @@session.time_zone AS timezone');
if ($database->name !== DB::connection()->getDatabaseName()
    || ! str_starts_with($database->version, '8.4.')
    || $database->timezone !== '+00:00'
    || DB::getSchemaBuilder()->hasTable('migrations')) {
    throw new RuntimeException('Browser fixture requires an isolated MySQL 8.4 schema with UTC.');
}

$adminPassword = (string) getenv('V27_IAM_BROWSER_ADMIN_PASSWORD');
$readerPassword = (string) getenv('V27_IAM_BROWSER_READER_PASSWORD');
$totpSecret = (string) getenv('V27_IAM_BROWSER_TOTP');
if (strlen($adminPassword) < 20 || strlen($readerPassword) < 20 || ! preg_match('/^[A-Z2-7]{32}$/D', $totpSecret)) {
    throw new RuntimeException('Synthetic fixture environment is incomplete.');
}

/** @param  array<string, bool|string|list<string>>  $options */
function runBrowserFixtureCommand(string $command, array $options): void
{
    $status = Artisan::call($command, [...$options, '--no-interaction' => true]);
    if ($status !== 0) {
        throw new RuntimeException($command.' failed: '.Artisan::output());
    }
}

$localizationMigrations = [
    'database/migrations/2026_12_04_000200_localize_v27_role_presets.php',
    'database/migrations/2026_12_04_000300_localize_v27_detail_page_names.php',
    'database/migrations/2026_12_04_000400_localize_v27_capability_metadata.php',
];
$baselineMigrations = [];
foreach (glob(database_path('migrations/*.php')) ?: [] as $migration) {
    $path = 'database/migrations/'.basename($migration);
    if (! in_array($path, $localizationMigrations, true)) {
        $baselineMigrations[] = $path;
    }
}

runBrowserFixtureCommand('migrate', ['--path' => $baselineMigrations, '--force' => true]);
runBrowserFixtureCommand('hrms:install', [
    '--company-code' => 'IAM-BROWSER',
    '--company-name' => '合成验收公司',
    '--admin-username' => 'v27-browser-admin',
    '--admin-email' => 'v27-admin@example.test',
    '--admin-password' => $adminPassword,
]);

$admin = User::query()->where('username', 'v27-browser-admin')->sole();
$admin->forceFill(['display_name' => '合成治理管理员'])->save();
MfaFactor::query()->create([
    'user_id' => (int) $admin->id,
    'type' => MfaFactor::TYPE_TOTP,
    'label' => 'V2.7 synthetic browser MFA',
    'secret_ciphertext' => Crypt::encryptString($totpSecret),
    'confirmed_at' => app(Clock::class)->now(),
]);
$fixtureUsers = [
    ['username' => 'v27-browser-reader', 'display_name' => '合成普通账号', 'role' => null],
    ['username' => 'v27-browser-page-operator', 'display_name' => '合成页面操作账号', 'role' => 'V27_BROWSER_ROLE'],
    ['username' => 'v27-browser-sod', 'display_name' => '合成职责分离账号', 'role' => 'AUDITOR'],
];
foreach ($fixtureUsers as $fixtureUser) {
    User::factory()->create([
        'username' => $fixtureUser['username'],
        'email' => null,
        'display_name' => $fixtureUser['display_name'],
        'password_hash' => app(PasswordHasher::class)->hash($readerPassword),
        'is_privileged' => false,
    ]);
}
app(RoleAdminService::class)->create([
    'code' => 'V27_BROWSER_ROLE',
    'name' => '用于中文验收的合成角色与较长名称',
    'purpose' => '验证目录读取和保存。',
    'capabilities' => [[
        'capability' => 'people.employee.read',
        'anchor_type' => 'COMPANY',
        'field_profile' => 'P0_PUBLIC',
    ]],
    'owner' => (int) $admin->id,
]);
app(RoleAdminService::class)->create([
    'code' => 'V27_BROWSER_TOAST_ROLE',
    'name' => '合成临时角色（真实失败验证）',
    'purpose' => '仅在浏览器保存前删除，用于验证真实服务端错误 Toast。',
    'capabilities' => [[
        'capability' => 'people.employee.read',
        'anchor_type' => 'COMPANY',
        'field_profile' => 'P0_PUBLIC',
    ]],
    'owner' => (int) $admin->id,
]);
$fixtureCatalogVersion = (int) IamCatalogRevision::query()->where('status', 'PUBLISHED')->max('version');
$fixtureToday = app(Clock::class)->now()->utc()->toDateString();
foreach ($fixtureUsers as $fixtureUser) {
    if ($fixtureUser['role'] === null || $fixtureUser['role'] === 'AUDITOR') {
        continue;
    }
    $user = User::query()->where('username', $fixtureUser['username'])->sole();
    app(UserRoleBindingService::class)->replace(
        (int) $user->id,
        (int) $user->refresh()->row_version,
        $fixtureCatalogVersion,
        [[
            'role_code' => $fixtureUser['role'],
            'parameters' => [],
            'valid_from' => $fixtureToday,
            'valid_to' => app(Clock::class)->now()->utc()->addDay()->toDateString(),
        ]],
        'Bind a synthetic browser verification user.',
        (int) $admin->id,
        Request::create('/v1/users/'.$user->id.'/role-bindings', 'PUT'),
    );
}

DB::table('roles')->where('code', 'SUPER_ADMIN')->update([
    'name' => 'Super administrator',
    'purpose' => 'Full authority inside the legal entity, time-boxed and reviewed.',
]);
DB::table('roles')->where('code', 'SYSTEM_ADMIN')->update(['name' => '运营定制系统管理员']);
DB::table('iam_pages')->where('page_code', 'workspace')->update(['name_zh' => 'Workspace']);
DB::table('iam_pages')->where('page_code', 'performance-cycle-detail')->update(['name_zh' => 'Performance Cycle Detail']);
DB::table('iam_pages')->where('page_code', 'recruitment-candidates-by-id')->update(['name_zh' => 'Recruitment Candidates By Id']);
DB::table('iam_pages')->where('page_code', 'employee-detail')->update(['name_zh' => '运营定制员工档案详情']);
DB::table('capabilities')->where('code', 'benefit.import')->update(['name_zh' => null, 'module_code' => null]);
DB::table('capabilities')->where('code', 'engagement.notice.publish')->update(['name_zh' => 'engagement.notice.publish']);
DB::table('capabilities')->where('code', 'engagement.notice.read')->update(['name_zh' => '运营定制公告读取']);

runBrowserFixtureCommand('migrate', ['--path' => $localizationMigrations, '--force' => true]);

$catalogVersion = (int) IamCatalogRevision::query()->where('status', 'PUBLISHED')->max('version');
$actorId = (int) $admin->id;
$fixtureDate = app(Clock::class)->now()->utc()->startOfDay();
foreach ([
    'pages' => ['system-pages', ['iam.page.read', 'iam.permission.read', 'iam.page.bind-permission']],
    'permissions' => ['system-permissions', ['iam.permission.read', 'iam.permission.update']],
    'business' => ['hr-employees', ['people.employee.read']],
] as $entry => [$pageCode, $capabilities]) {
    $roleCode = 'V27_BROWSER_'.strtoupper($entry);
    $role = app(RoleAdminService::class)->create([
        'code' => $roleCode,
        'name' => 'Synthetic browser '.$entry,
        'purpose' => 'Verify access to one IAM workspace entry.',
        'owner' => $actorId,
    ]);
    app(RoleAuthorizationService::class)->replace(
        $roleCode,
        (int) $role['version'],
        $catalogVersion,
        [$pageCode],
        array_map(static fn (string $code): array => [
            'capability' => $code,
            'anchor_type' => 'COMPANY',
            'field_profile' => 'P0_PUBLIC',
        ], $capabilities),
        $actorId,
    );
    $operator = User::factory()->create([
        'username' => 'v27-browser-'.$entry,
        'email' => null,
        'display_name' => 'Synthetic browser '.$entry,
        'password_hash' => app(PasswordHasher::class)->hash($readerPassword),
        'is_privileged' => false,
    ]);
    app(UserRoleBindingService::class)->replace(
        (int) $operator->id,
        (int) $operator->refresh()->row_version,
        $catalogVersion,
        [[
            'role_code' => $roleCode,
            'parameters' => [],
            'valid_from' => $fixtureDate->toDateString(),
            'valid_to' => $fixtureDate->addDay()->toDateString(),
        ]],
        'Bind a synthetic IAM workspace operator.',
        $actorId,
        Request::create('/v1/users/'.$operator->id.'/role-bindings', 'PUT'),
    );
}

echo json_encode([
    'database' => $database->name,
    'mysql' => $database->version,
    'timezone' => $database->timezone,
    'migrations' => DB::table('migrations')->whereIn('migration', array_map(static fn (string $path): string => basename($path, '.php'), $localizationMigrations))->orderBy('id')->pluck('migration')->all(),
    'roles' => DB::table('roles')->whereIn('code', ['SUPER_ADMIN', 'SYSTEM_ADMIN'])->pluck('name', 'code')->all(),
    'pages' => DB::table('iam_pages')->whereIn('page_code', ['workspace', 'employee-detail', 'performance-cycle-detail', 'recruitment-candidates-by-id'])->pluck('name_zh', 'page_code')->all(),
    'capabilities' => DB::table('capabilities')->whereIn('code', ['benefit.import', 'engagement.notice.publish', 'engagement.notice.read'])->pluck('name_zh', 'code')->all(),
], JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE).PHP_EOL;
