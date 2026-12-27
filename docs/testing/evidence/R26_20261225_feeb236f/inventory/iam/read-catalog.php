<?php

declare(strict_types=1);

// Read-only extractor: no vendor autoload, Laravel boot, environment, database,
// session, container, network, factories or role writes. Only pure code-owned
// catalog constructors and checked-in generated arrays are evaluated.
$root = dirname(__DIR__, 6);
if (! is_file($root.'/AGENTS.md') || ! is_dir($root.'/backend/app/Modules/IAM')) {
    throw new RuntimeException('Repository root check failed.');
}
spl_autoload_register(static function (string $class) use ($root): void {
    if (! str_starts_with($class, 'App\\')) {
        throw new RuntimeException('Only application pure metadata classes may load: '.$class);
    }
    $file = $root.'/backend/app/'.str_replace('\\', '/', substr($class, 4)).'.php';
    if (! is_file($file)) {
        throw new RuntimeException('Missing metadata class.');
    }
    require_once $file;
});

function normalize(mixed $value): mixed
{
    if ($value instanceof BackedEnum) {
        return $value->value;
    }
    if (is_array($value)) {
        return array_map('normalize', $value);
    }
    if (is_object($value)) {
        return normalize(get_object_vars($value));
    }
    return $value;
}

$base = $root.'/backend/app/Modules/IAM/Authorization/';
$registered = new App\Modules\IAM\Authorization\RegisteredResourceCatalog;
$permissionResources = new App\Modules\IAM\Authorization\PermissionResourceCatalog(registered: $registered);
$catalog = [
    'extraction_mode' => 'PURE_COMPILED_METADATA_NO_APPLICATION_OR_DATABASE',
    'capabilities' => (new App\Modules\IAM\Authorization\CapabilityCatalog)->all(),
    'roles' => App\Modules\IAM\Authorization\RoleTemplateCatalog::templates(),
    'role_page_assignments' => (new App\Modules\IAM\Authorization\RolePageAssignmentCatalog)->allAssignments(),
    'registered_resources' => $registered->resources(),
    'registered_pages' => $registered->pages(),
    'compatible_pages' => $permissionResources->pages(),
    'assignable_page_codes' => $permissionResources->assignablePageCodes(),
    'page_actions' => require $base.'pageActions.generated.php',
    'ui_business_permissions' => require $base.'uiBusinessPermissions.generated.php',
    'data_scope_templates' => App\Modules\IAM\Authorization\DataScopeTemplateCatalog::templates(),
    'dynamic_anchor_keys' => App\Modules\IAM\Authorization\DynamicAnchorCatalog::keys(),
    'sensitive_fields' => App\Modules\IAM\Authorization\SensitiveFieldCatalog::fields(),
    'field_profiles' => App\Shared\Authorization\FieldProfile::cases(),
    'anchors' => App\Shared\Authorization\AnchorType::cases(),
];
echo json_encode(normalize($catalog), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR).PHP_EOL;
