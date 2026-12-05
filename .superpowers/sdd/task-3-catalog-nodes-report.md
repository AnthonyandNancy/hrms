# Task 3 catalog nodes report

## RED

Command, run from `backend`:

```bash
APP_KEY='base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/IAM/PageCatalogApiTest.php --filter=test_catalog_projects_ui_nodes_with_uniform_permission_fields
```

Result: **RED**, PHPUnit 12.5.45, 1 test / 6 assertions, 1 failure. The expected failure was `Failed asserting that an array has the key 'ui_nodes'.` at `backend/tests/Feature/IAM/PageCatalogApiTest.php:48`.

## GREEN

Focused command after implementation:

```bash
APP_KEY='base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/IAM/PageCatalogApiTest.php --filter=test_catalog_projects_ui_nodes_with_uniform_permission_fields
```

Result: **GREEN**, 1 test / 10 assertions. The test also confirms an existing `people.employee` owner is projected into `hr-employees.ui_permissions`.

Full affected file after Pint:

```bash
APP_KEY='base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' ../.tools/php/php.exe -d memory_limit=1G vendor/bin/phpunit --colors=never tests/Feature/IAM/PageCatalogApiTest.php
```

Result: **GREEN**, 7 tests / 77 assertions.

## Implementation

- Added one minimal API test asserting `data.ui_nodes` is present, non-empty, and exposes the uniform fields `page_code`, `node_type`, `parent_code`, `detail_of`, `logical_menu_code`, `name_zh`, `sort_order`, `menu_visible`, `effective_state`, `grantable_page`, `ui_permissions`, and `entry_permission`.
- Added `PageCatalogRepository::uiNodes()` using existing `allPages()`, `uiPermissionDefinitions()`, `IamUiPermission`, and the existing catalog version source. It returns all known database nodes, aggregates configured UI permission items and exact operations by owner, preserves labels/metadata, derives effective state from node state and parent-chain activity, and marks only non-directory nodes with an ACTIVE complete parent chain as grantable. Exact definition matching uses the established PHP NUL pair key (`$permissionKey."\0".$operationKey`).
- Directory entry permissions are exposed only when an existing active source-present `nav.directory.entry.*`/`read` row is present; otherwise `entry_permission` is `null`.
- Added `ui_nodes` to the existing `GET /v1/pages/catalog` response while retaining `pages`, `directories`, `action_definitions`, `assignable_page_codes`, `read_only`, and `catalog_version`.
- Ran Pint with `--dirty --format agent`; it formatted `PageCatalogRepository.php`.

## Not covered

- OpenAPI and generated frontend contract updates were not included in this narrow backend subtask.
- Detailed projection behavior for role/session ancestor propagation, hidden deep links, directory empty states, custom directory controls, and API denial paths remains covered by the broader Task 3 work.
