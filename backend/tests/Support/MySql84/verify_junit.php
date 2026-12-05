<?php

declare(strict_types=1);

const EXPECTED_MANIFEST = __DIR__.'/v27-iam-expected-tests.json';

/**
 * @return array{suite: string, expected_case_count: int, identities: list<string>}
 */
function loadExpected(string $path): array
{
    $contents = @file_get_contents($path);
    if ($contents === false) {
        throw new RuntimeException('manifest_missing');
    }

    try {
        $manifest = json_decode($contents, true, 512, JSON_THROW_ON_ERROR);
    } catch (JsonException) {
        throw new RuntimeException('manifest_invalid');
    }

    if (! is_array($manifest) || ($manifest['schema_version'] ?? null) !== 1 ||
        ! is_string($manifest['suite'] ?? null) || ! is_int($manifest['expected_case_count'] ?? null) ||
        ! is_array($manifest['classes'] ?? null) || $manifest['suite'] !== 'V27IamIntegration' ||
        $manifest['expected_case_count'] !== 36 || count($manifest['classes']) !== 7) {
        throw new RuntimeException('manifest_invalid');
    }

    $identities = [];
    foreach ($manifest['classes'] as $classGroup) {
        if (! is_array($classGroup) || ! is_string($classGroup['class'] ?? null) || ! is_array($classGroup['cases'] ?? null)) {
            throw new RuntimeException('manifest_invalid');
        }

        foreach ($classGroup['cases'] as $case) {
            if (! is_array($case) || ! is_string($case['method'] ?? null) ||
                ! array_key_exists('dataset', $case) ||
                (! is_string($case['dataset'] ?? null) && ($case['dataset'] ?? null) !== null)) {
                throw new RuntimeException('manifest_invalid');
            }

            $name = $case['dataset'] === null
                ? $case['method']
                : $case['method'].' with data set "'.$case['dataset'].'"';
            $key = json_encode([$classGroup['class'], $name], JSON_THROW_ON_ERROR);
            if (isset($identities[$key])) {
                throw new RuntimeException('manifest_duplicate_identity');
            }
            $identities[$key] = $classGroup['class'].'::'.$name;
        }
    }

    if (count($identities) !== $manifest['expected_case_count']) {
        throw new RuntimeException('manifest_count_mismatch');
    }

    $display = array_values($identities);
    sort($display, SORT_STRING);

    return ['suite' => $manifest['suite'], 'expected_case_count' => count($identities), 'identities' => $display];
}

/**
 * @param  array{suite: string, expected_case_count: int, identities: list<string>}  $expected
 * @return array<string, mixed>
 */
function verifyReport(string $path, string $suiteName, int $phpunitStatus, array $expected): array
{
    if ($suiteName !== $expected['suite']) {
        throw new RuntimeException('suite_not_eligible');
    }
    if ($phpunitStatus !== 0) {
        throw new RuntimeException('phpunit_nonzero');
    }
    if (! is_file($path) || ! is_readable($path)) {
        throw new RuntimeException('junit_missing');
    }
    $size = filesize($path);
    if ($size === false || $size === 0 || $size > 16777216) {
        throw new RuntimeException('junit_size_invalid');
    }

    $xml = @file_get_contents($path);
    if (! is_string($xml) || $xml === '') {
        throw new RuntimeException('junit_unreadable');
    }

    if (stripos($xml, '<!DOCTYPE') !== false || stripos($xml, '<!ENTITY') !== false) {
        throw new RuntimeException('junit_xml_invalid');
    }
    $previous = libxml_use_internal_errors(true);
    libxml_clear_errors();
    $document = new DOMDocument;
    $document->resolveExternals = false;
    $document->substituteEntities = false;
    $loaded = $document->loadXML($xml, LIBXML_NONET | LIBXML_NOBLANKS | LIBXML_COMPACT);
    $hasErrors = libxml_get_errors() !== [];
    libxml_clear_errors();
    libxml_use_internal_errors($previous);

    if (! $loaded || $hasErrors || $document->doctype !== null || $document->documentElement?->tagName !== 'testsuites') {
        throw new RuntimeException('junit_xml_invalid');
    }

    $topSuites = [];
    foreach ($document->documentElement->childNodes as $child) {
        if ($child instanceof DOMElement) {
            if ($child->tagName !== 'testsuite') {
                throw new RuntimeException('junit_structure_invalid');
            }
            $topSuites[] = $child;
        }
    }

    if (count($topSuites) !== 1) {
        throw new RuntimeException('junit_suite_mismatch');
    }
    $configWrapper = false;
    if ($topSuites[0]->getAttribute('name') !== $suiteName) {
        $wrapperName = str_replace(chr(92), '/', $topSuites[0]->getAttribute('name'));
        if (basename($wrapperName) !== 'phpunit.mysql.xml') {
            throw new RuntimeException('junit_suite_mismatch');
        }
        $children = [];
        foreach ($topSuites[0]->childNodes as $child) {
            if ($child instanceof DOMElement) {
                $children[] = $child;
            }
        }
        if (count($children) !== 1 || $children[0]->tagName !== 'testsuite' || $children[0]->getAttribute('name') !== $suiteName) {
            throw new RuntimeException('junit_suite_mismatch');
        }
        $configWrapper = true;
    }

    $testcases = [];
    $suiteNodes = [];
    $walk = static function (DOMElement $suite) use (&$walk, &$testcases, &$suiteNodes): void {
        $suiteNodes[] = $suite;
        foreach ($suite->childNodes as $child) {
            if (! $child instanceof DOMElement) {
                continue;
            }
            if ($child->tagName === 'testcase') {
                $testcases[] = $child;
            } elseif ($child->tagName === 'testsuite') {
                $walk($child);
            } else {
                throw new RuntimeException('junit_structure_invalid');
            }
        }
    };
    $walk($topSuites[0]);

    if ($testcases === []) {
        throw new RuntimeException('junit_empty');
    }

    $actual = [];
    $assertions = 0;
    $failures = 0;
    $errors = 0;
    $skipped = 0;
    foreach ($testcases as $testcase) {
        if (! $testcase->hasAttribute('class') || ! $testcase->hasAttribute('name') ||
            $testcase->getAttribute('class') === '' || $testcase->getAttribute('name') === '') {
            throw new RuntimeException('junit_identity_invalid');
        }
        $key = json_encode([$testcase->getAttribute('class'), $testcase->getAttribute('name')], JSON_THROW_ON_ERROR);
        if (isset($actual[$key])) {
            throw new RuntimeException('junit_duplicate_identity');
        }
        $actual[$key] = $testcase->getAttribute('class').'::'.$testcase->getAttribute('name');
        if (! $testcase->hasAttribute('assertions') || ! ctype_digit($testcase->getAttribute('assertions'))) {
            throw new RuntimeException('junit_assertions_invalid');
        }
        $assertions += (int) $testcase->getAttribute('assertions');
        foreach ($testcase->childNodes as $child) {
            if (! $child instanceof DOMElement) {
                continue;
            }
            if ($child->tagName === 'failure') {
                $failures++;
            } elseif ($child->tagName === 'error') {
                $errors++;
            } elseif ($child->tagName === 'skipped') {
                $skipped++;
            } else {
                throw new RuntimeException('junit_structure_invalid');
            }
        }
    }

    foreach ($suiteNodes as $node) {
        $descendantCount = 0;
        $descendantAssertions = 0;
        $descendantFailures = 0;
        $descendantErrors = 0;
        $descendantSkipped = 0;
        foreach ($testcases as $testcase) {
            if ($testcase->parentNode instanceof DOMElement && isDescendantOf($testcase, $node)) {
                $descendantCount++;
                $descendantAssertions += (int) $testcase->getAttribute('assertions');
                foreach ($testcase->childNodes as $child) {
                    if (! $child instanceof DOMElement) {
                        continue;
                    }
                    $descendantFailures += $child->tagName === 'failure' ? 1 : 0;
                    $descendantErrors += $child->tagName === 'error' ? 1 : 0;
                    $descendantSkipped += $child->tagName === 'skipped' ? 1 : 0;
                }
            }
        }
        assertAggregate($node, 'tests', $descendantCount);
        assertAggregate($node, 'assertions', $descendantAssertions);
        assertAggregate($node, 'failures', $descendantFailures);
        assertAggregate($node, 'errors', $descendantErrors);
        assertAggregate($node, 'skipped', $descendantSkipped);
    }

    if ($failures !== 0 || $errors !== 0 || $skipped !== 0) {
        throw new RuntimeException('junit_has_faults_or_skips');
    }
    if (count($actual) !== $expected['expected_case_count']) {
        throw new RuntimeException('junit_count_mismatch');
    }
    $expectedMap = [];
    foreach ($expected['identities'] as $identity) {
        $separator = strpos($identity, '::');
        if ($separator === false) {
            throw new RuntimeException('manifest_invalid');
        }
        $class = substr($identity, 0, $separator);
        $name = substr($identity, $separator + 2);
        $expectedMap[json_encode([$class, $name], JSON_THROW_ON_ERROR)] = true;
    }
    if (array_diff_key($actual, $expectedMap) !== [] || array_diff_key($expectedMap, $actual) !== []) {
        throw new RuntimeException('junit_identity_mismatch');
    }

    return [
        'schema_version' => 1,
        'suite' => $suiteName,
        'status' => 'PASS',
        'tests' => count($actual),
        'assertions' => $assertions,
        'failures' => $failures,
        'errors' => $errors,
        'skipped' => 0,
        'incomplete' => 0,
        'skipped_or_incomplete' => 0,
        'identities' => $expected['identities'],
        'xml_shape' => ['root' => 'testsuites', 'selected_suite' => $suiteName, 'config_wrapper' => $configWrapper],
        'phpunit_ran' => true,
        'phpunit_exit_code' => $phpunitStatus,
        'phase' => 'complete',
        'phase_exit_code' => 0,
        'run_id' => null,
    ];
}

function isDescendantOf(DOMNode $node, DOMElement $ancestor): bool
{
    $parent = $node->parentNode;
    while ($parent instanceof DOMNode) {
        if ($parent->isSameNode($ancestor)) {
            return true;
        }
        $parent = $parent->parentNode;
    }

    return false;
}

function assertAggregate(DOMElement $suite, string $attribute, int $expected): void
{
    if (! $suite->hasAttribute($attribute) || ! ctype_digit($suite->getAttribute($attribute)) ||
        (int) $suite->getAttribute($attribute) !== $expected) {
        throw new RuntimeException('junit_aggregate_mismatch');
    }
}

/** @return array<string, mixed> */
function readTransport(string $path, string $runId, int $runnerStatus): array
{
    if (preg_match('/^[a-z0-9]{16,32}$/D', $runId) !== 1 || ! is_file($path)) {
        throw new RuntimeException('transport_invalid');
    }

    $contents = file_get_contents($path);
    if (! is_string($contents) || strlen($contents) > 16777216) {
        throw new RuntimeException('transport_invalid');
    }

    $records = [];
    foreach (preg_split('/\\r?\\n/', $contents) as $line) {
        if (str_starts_with($line, 'V27_JUNIT_RESULT:')) {
            $records[] = $line;
        }
    }
    if (count($records) !== 1 || preg_match('/^V27_JUNIT_RESULT:([a-z0-9]{16,32}):([A-Za-z0-9+\\/=]+)$/D', $records[0], $matches) !== 1 || $matches[1] !== $runId) {
        throw new RuntimeException('transport_invalid');
    }

    $decoded = base64_decode($matches[2], true);
    if ($decoded === false || base64_encode($decoded) !== $matches[2]) {
        throw new RuntimeException('transport_invalid');
    }
    try {
        $result = json_decode($decoded, true, 32, JSON_THROW_ON_ERROR);
    } catch (JsonException) {
        throw new RuntimeException('transport_invalid');
    }

    $expected = loadExpected(EXPECTED_MANIFEST);
    $required = ['schema_version', 'suite', 'status', 'tests', 'assertions', 'failures', 'errors', 'skipped', 'incomplete',
        'skipped_or_incomplete', 'identities', 'xml_shape', 'phpunit_ran', 'phpunit_exit_code', 'phase', 'phase_exit_code', 'run_id'];
    if (($result['status'] ?? null) === 'FAIL') {
        $required[] = 'reason';
    }
    if (! is_array($result) || ! in_array(($result['status'] ?? null), ['PASS', 'FAIL'], true) ||
        array_diff(array_keys($result), $required) !== [] || array_diff($required, array_keys($result)) !== [] ||
        ($result['suite'] ?? null) !== $expected['suite'] || ($result['run_id'] ?? null) !== $runId ||
        ($result['schema_version'] ?? null) !== 1 || ! is_bool($result['phpunit_ran'] ?? null) ||
        ! is_int($result['phpunit_exit_code'] ?? null) || ! is_int($result['phase_exit_code'] ?? null) ||
        ! in_array($result['phase'] ?? null, ['complete', 'preparation', 'phpunit', 'verification'], true)) {
        throw new RuntimeException('transport_invalid');
    }
    if ($result['status'] === 'FAIL') {
        $allowed = ['phpunit_nonzero', 'junit_missing', 'junit_size_invalid', 'junit_unreadable', 'junit_xml_invalid', 'junit_suite_mismatch',
            'junit_structure_invalid', 'junit_empty', 'junit_identity_invalid', 'junit_duplicate_identity', 'junit_assertions_invalid',
            'junit_aggregate_mismatch', 'junit_has_faults_or_skips', 'junit_count_mismatch', 'junit_identity_mismatch', 'suite_not_eligible'];
        if (! in_array($result['reason'] ?? null, $allowed, true) ||
            ($result['phpunit_exit_code'] ?? null) !== 125 && (! is_int($result['phpunit_exit_code'] ?? null) || $result['phpunit_exit_code'] < 0 || $result['phpunit_exit_code'] > 255) ||
            ! array_key_exists('tests', $result) || $result['tests'] !== null ||
            ! array_key_exists('assertions', $result) || $result['assertions'] !== null ||
            ! array_key_exists('failures', $result) || $result['failures'] !== null ||
            ! array_key_exists('errors', $result) || $result['errors'] !== null ||
            ! array_key_exists('skipped', $result) || $result['skipped'] !== null ||
            ! array_key_exists('incomplete', $result) || $result['incomplete'] !== null ||
            ! array_key_exists('skipped_or_incomplete', $result) || $result['skipped_or_incomplete'] !== null ||
            ($result['identities'] ?? null) !== [] || ! array_key_exists('xml_shape', $result) || $result['xml_shape'] !== null ||
            $runnerStatus === 0 || $runnerStatus !== $result['phase_exit_code'] ||
            ($result['phase'] === 'preparation' && ($result['phpunit_ran'] !== false || $result['phpunit_exit_code'] !== 125)) ||
            ($result['phase'] === 'phpunit' && ($result['phpunit_ran'] !== true || $result['phpunit_exit_code'] !== $result['phase_exit_code'])) ||
            ($result['phase'] === 'verification' && ($result['phpunit_ran'] !== true || $result['phpunit_exit_code'] !== 0)) ||
            ($result['phase'] === 'phpunit' && ($result['reason'] !== 'phpunit_nonzero' || $result['phpunit_exit_code'] === 0)) ||
            ($result['phase'] === 'complete')) {
            throw new RuntimeException('transport_invalid');
        }

        return $result;
    }
    if ($runnerStatus !== 0 || ($result['phase'] ?? null) !== 'complete' || ($result['phase_exit_code'] ?? null) !== 0 ||
        ($result['phpunit_ran'] ?? null) !== true || ($result['phpunit_exit_code'] ?? null) !== 0 ||
        ($result['suite'] ?? null) !== $expected['suite'] || ($result['tests'] ?? null) !== $expected['expected_case_count'] ||
        ! is_int($result['assertions'] ?? null) || $result['assertions'] <= 0 ||
        ($result['failures'] ?? null) !== 0 || ($result['errors'] ?? null) !== 0 ||
        ($result['skipped'] ?? null) !== 0 || ($result['incomplete'] ?? null) !== 0 ||
        ($result['skipped_or_incomplete'] ?? null) !== 0 || ($result['identities'] ?? null) !== $expected['identities'] ||
        ($result['run_id'] ?? null) !== $runId ||
        ! is_array($result['xml_shape'] ?? null) || array_keys($result['xml_shape']) !== ['root', 'selected_suite', 'config_wrapper'] ||
        $result['xml_shape']['root'] !== 'testsuites' || $result['xml_shape']['selected_suite'] !== $expected['suite'] ||
        ! is_bool($result['xml_shape']['config_wrapper']) ||
        array_diff(array_keys($result), ['schema_version', 'suite', 'status', 'tests', 'assertions', 'failures', 'errors', 'skipped', 'incomplete', 'skipped_or_incomplete', 'identities', 'xml_shape', 'phpunit_ran', 'phpunit_exit_code', 'phase', 'phase_exit_code', 'run_id']) !== []) {
        throw new RuntimeException('transport_invalid');
    }

    return $result;
}

function testCaseXml(string $class, string $name, string $status = ''): string
{
    return '<testcase class="'.htmlspecialchars($class, ENT_XML1 | ENT_QUOTES).'" name="'.htmlspecialchars($name, ENT_XML1 | ENT_QUOTES).'" assertions="1">'.$status.'</testcase>';
}

/**
 * @param  list<string>  $identities
 * @return array{0: string, 1: string}
 */
function buildSelfTestReport(array $identities): array
{
    $cases = '';
    foreach ($identities as $identity) {
        [$class, $name] = explode('::', $identity, 2);
        $cases .= testCaseXml($class, $name);
    }
    $count = count($identities);
    $suite = '<testsuite name="V27IamIntegration" tests="'.$count.'" assertions="'.$count.'" failures="0" errors="0" skipped="0">'.$cases.'</testsuite>';

    return [$suite, $cases];
}

function runSelfTest(): void
{
    $expected = loadExpected(EXPECTED_MANIFEST);
    [$goodSuite, $goodCases] = buildSelfTestReport($expected['identities']);
    $tmp = tempnam(sys_get_temp_dir(), 'v27-junit-');
    if (! is_string($tmp)) {
        throw new RuntimeException('self_test_tempfile_failed');
    }
    $pass = verifySynthetic('<?xml version="1.0"?><testsuites>'.$goodSuite.'</testsuites>', 'V27IamIntegration', 0, $expected, $tmp);
    if (($pass['tests'] ?? null) !== $expected['expected_case_count']) {
        throw new RuntimeException('self_test_good_report_failed');
    }
    $wrappedSuite = '<testsuite name="/var/www/html/backend/phpunit.mysql.xml" tests="'.count($expected['identities']).'" assertions="'.count($expected['identities']).'" failures="0" errors="0" skipped="0">'.$goodSuite.'</testsuite>';
    $wrapped = verifySynthetic('<?xml version="1.0"?><testsuites>'.$wrappedSuite.'</testsuites>', 'V27IamIntegration', 0, $expected, $tmp);
    if (($wrapped['xml_shape']['config_wrapper'] ?? null) !== true) {
        throw new RuntimeException('self_test_config_wrapper_failed');
    }

    $other = testCaseXml('Tests\\Integration\\IAM\\SubstitutedTest', 'test_replacement');
    $cases = array_map(static fn (string $identity): string => testCaseXml(...explode('::', $identity, 2)), $expected['identities']);
    $skipCases = $cases;
    $skipCases[0] = str_replace('assertions="1">', 'assertions="1"><skipped/>', $skipCases[0]);
    $failureCases = $cases;
    $failureCases[0] = str_replace('assertions="1">', 'assertions="1"><failure/>', $failureCases[0]);
    $errorCases = $cases;
    $errorCases[0] = str_replace('assertions="1">', 'assertions="1"><error/>', $errorCases[0]);
    $mutations = [
        'empty' => '<testsuites><testsuite name="V27IamIntegration" tests="0" assertions="0" failures="0" errors="0" skipped="0"/></testsuites>',
        'missing testcase' => '<testsuites><testsuite name="V27IamIntegration" tests="'.($count = count($expected['identities']) - 1).'" assertions="'.$count.'" failures="0" errors="0" skipped="0">'.implode('', array_slice($cases, 1)).'</testsuite></testsuites>',
        'corrupt XML' => '<testsuites><testsuite></testsuites>',
        'DOCTYPE external entity' => '<!DOCTYPE testsuites [<!ENTITY secret SYSTEM "file:///etc/passwd">]><testsuites><testsuite name="V27IamIntegration" tests="1" failures="0" errors="0" skipped="0">'.testCaseXml('x', 'y').'&secret;</testsuite></testsuites>',
        'wrong suite' => '<testsuites><testsuite name="Integration" tests="'.count($expected['identities']).'" assertions="'.count($expected['identities']).'" failures="0" errors="0" skipped="0">'.$goodCases.'</testsuite></testsuites>',
        'same-count substitution' => '<testsuites><testsuite name="V27IamIntegration" tests="'.count($expected['identities']).'" assertions="'.count($expected['identities']).'" failures="0" errors="0" skipped="0">'.implode('', array_slice($cases, 0, count($expected['identities']) - 1)).$other.'</testsuite></testsuites>',
        'duplicate identity' => '<testsuites><testsuite name="V27IamIntegration" tests="'.(count($expected['identities']) + 1).'" assertions="'.(count($expected['identities']) + 1).'" failures="0" errors="0" skipped="0">'.$goodCases.array_shift($cases).'</testsuite></testsuites>',
        'extra identity' => '<testsuites><testsuite name="V27IamIntegration" tests="'.(count($expected['identities']) + 1).'" assertions="'.(count($expected['identities']) + 1).'" failures="0" errors="0" skipped="0">'.$goodCases.$other.'</testsuite></testsuites>',
        'skip' => '<testsuites><testsuite name="V27IamIntegration" tests="'.count($expected['identities']).'" assertions="'.count($expected['identities']).'" failures="0" errors="0" skipped="1">'.implode('', $skipCases).'</testsuite></testsuites>',
        'incomplete' => '<testsuites><testsuite name="V27IamIntegration" tests="'.count($expected['identities']).'" assertions="'.count($expected['identities']).'" failures="0" errors="0" skipped="1">'.implode('', $skipCases).'</testsuite></testsuites>',
        'failure' => '<testsuites><testsuite name="V27IamIntegration" tests="'.count($expected['identities']).'" assertions="'.count($expected['identities']).'" failures="1" errors="0" skipped="0">'.implode('', $failureCases).'</testsuite></testsuites>',
        'error' => '<testsuites><testsuite name="V27IamIntegration" tests="'.count($expected['identities']).'" assertions="'.count($expected['identities']).'" failures="0" errors="1" skipped="0">'.implode('', $errorCases).'</testsuite></testsuites>',
        'identity substitution dataset' => '<testsuites><testsuite name="V27IamIntegration" tests="'.count($expected['identities']).'" assertions="'.count($expected['identities']).'" failures="0" errors="0" skipped="0">'.implode('', array_slice($cases, 0, count($expected['identities']) - 1)).testCaseXml('Tests\\Integration\\IAM\\MySql84DateShadowTest', 'test_preflight_and_backfill_fail_closed_for_invalid_mysql_sessions with data set "not the expected label"').'</testsuite></testsuites>',
    ];
    foreach ($mutations as $label => $xml) {
        try {
            verifySynthetic($xml, 'V27IamIntegration', 0, $expected, $tmp);
            throw new RuntimeException('self_test_accepted_'.$label);
        } catch (RuntimeException $exception) {
            $expectedReason = in_array($label, ['skip', 'incomplete', 'failure', 'error'], true)
                ? 'junit_has_faults_or_skips'
                : null;
            if (str_starts_with($exception->getMessage(), 'self_test_accepted_') ||
                ($expectedReason !== null && $exception->getMessage() !== $expectedReason)) {
                throw new RuntimeException($label.':'.$exception->getMessage());
            }
        }
    }

    $badAssertions = str_replace('assertions="1"', 'assertions="invalid"', $goodCases);
    try {
        verifySynthetic('<testsuites><testsuite name="V27IamIntegration" tests="'.count($expected['identities']).'" assertions="'.count($expected['identities']).'" failures="0" errors="0" skipped="0">'.$badAssertions.'</testsuite></testsuites>', 'V27IamIntegration', 0, $expected, $tmp);
        throw new RuntimeException('self_test_accepted_invalid_assertions');
    } catch (RuntimeException $exception) {
        if ($exception->getMessage() !== 'junit_assertions_invalid') {
            throw $exception;
        }
    }

    try {
        verifySynthetic('<?xml version="1.0"?><testsuites>'.$goodSuite.'</testsuites>', 'Integration', 0, $expected, $tmp);
        throw new RuntimeException('self_test_accepted_non_iam_suite');
    } catch (RuntimeException $exception) {
        if ($exception->getMessage() === 'self_test_accepted_non_iam_suite') {
            throw $exception;
        }
    }
    try {
        verifyReport($tmp.'.missing', 'V27IamIntegration', 0, $expected);
        throw new RuntimeException('self_test_accepted_missing_file');
    } catch (RuntimeException $exception) {
        if ($exception->getMessage() === 'self_test_accepted_missing_file') {
            throw $exception;
        }
    }
    try {
        verifySynthetic('<?xml version="1.0"?><testsuites>'.$goodSuite.'</testsuites>', 'V27IamIntegration', 1, $expected, $tmp);
        throw new RuntimeException('self_test_accepted_nonzero_phpunit');
    } catch (RuntimeException $exception) {
        if ($exception->getMessage() === 'self_test_accepted_nonzero_phpunit') {
            throw $exception;
        }
    }

    $runId = '0123456789abcdef';
    $pass['phpunit_ran'] = true;
    $pass['phpunit_exit_code'] = 0;
    $pass['phase'] = 'complete';
    $pass['phase_exit_code'] = 0;
    $pass['run_id'] = $runId;
    $record = 'V27_JUNIT_RESULT:'.$runId.':'.base64_encode(json_encode($pass, JSON_THROW_ON_ERROR));
    file_put_contents($tmp, 'PHPUnit log
'.$record.'
');
    try {
        $transportPass = readTransport($tmp, $runId, 0);
    } catch (Throwable $exception) {
        throw new RuntimeException('self_test_transport_good:'.$exception->getMessage().'@'.$exception->getLine());
    }
    if ($transportPass['status'] !== 'PASS') {
        throw new RuntimeException('self_test_transport_good_failed');
    }
    $transportCases = [
        'missing record' => "PHPUnit log\n",
        'duplicate record' => $record."\n".$record."\n",
        'wrong run id' => str_replace($runId, 'fedcba9876543210', $record),
        'invalid base64' => 'V27_JUNIT_RESULT:'.$runId.':not-base64',
        'corrupt JSON' => 'V27_JUNIT_RESULT:'.$runId.':'.base64_encode('{broken'),
    ];
    foreach (['identities', 'tests', 'skipped', 'phpunit_exit_code', 'schema_version', 'status', 'unexpected_secret'] as $key) {
        $bad = $pass;
        $bad[$key] = match ($key) {
            'identities' => array_slice($bad['identities'], 1),
            'tests' => 23,
            'skipped', 'phpunit_exit_code' => 1,
            'schema_version' => 2,
            'status' => 'unrecognised',
            default => 'must not leak',
        };
        $transportCases['invalid '.$key] = 'V27_JUNIT_RESULT:'.$runId.':'.base64_encode(json_encode($bad, JSON_THROW_ON_ERROR));
    }
    foreach ($transportCases as $label => $content) {
        file_put_contents($tmp, $content);
        try {
            readTransport($tmp, $runId, 0);
            throw new RuntimeException('self_test_accepted_transport_'.$label);
        } catch (RuntimeException $exception) {
            if (str_starts_with($exception->getMessage(), 'self_test_accepted_')) {
                throw new RuntimeException($label.':accepted');
            }
        }
    }
    $malformedFailure = failureResult('transport_invalid', 125, $runId, false, 'verification', 1);
    $malformedFailure['tests'] = 'PRIVATE_TEST_SECRET';
    $malformedFailure['identities'] = ['PRIVATE_IDENTITY_SECRET'];
    $malformedRecord = 'V27_JUNIT_RESULT:'.$runId.':'.base64_encode(json_encode($malformedFailure, JSON_THROW_ON_ERROR));
    file_put_contents($tmp, $malformedRecord."\n");
    try {
        readTransport($tmp, $runId, 1);
        throw new RuntimeException('self_test_accepted_malformed_transport_failure');
    } catch (RuntimeException $exception) {
        if ($exception->getMessage() === 'self_test_accepted_malformed_transport_failure') {
            throw $exception;
        }
    }

    $fail = failureResult('phpunit_nonzero', 2, $runId, true, 'phpunit', 2);
    $failRecord = 'V27_JUNIT_RESULT:'.$runId.':'.base64_encode(json_encode($fail, JSON_THROW_ON_ERROR));
    file_put_contents($tmp, $failRecord.'
');
    try {
        $failureTransport = readTransport($tmp, $runId, 2);
    } catch (Throwable $e) {
        fwrite(STDERR, 'FAIL_TRANSPORT_CASE='.$e->getMessage()."\n");
        throw new RuntimeException('failure_transport');
    }
    if ($failureTransport['status'] !== 'FAIL') {
        throw new RuntimeException('self_test_transport_failure_failed');
    }
    @unlink($tmp);
    echo 'PASS: JUnit verifier: exact '.count($expected['identities']).' identities, XML rejection and 13 strict transport cases'.PHP_EOL;

}

/** @return array<string, mixed> */
function failureResult(string $reason, ?int $phpunitExitCode, ?string $runId, bool $phpunitRan = false, string $phase = 'verification', int $phaseExitCode = 1): array
{
    return [
        'schema_version' => 1,
        'suite' => 'V27IamIntegration',
        'status' => 'FAIL',
        'tests' => null,
        'assertions' => null,
        'failures' => null,
        'errors' => null,
        'skipped' => null,
        'incomplete' => null,
        'skipped_or_incomplete' => null,
        'identities' => [],
        'xml_shape' => null,
        'phpunit_ran' => $phpunitRan,
        'phpunit_exit_code' => $phpunitExitCode,
        'phase' => $phase,
        'phase_exit_code' => $phaseExitCode,
        'run_id' => $runId,
        'reason' => preg_match('/^[a-z_]{1,64}$/D', $reason) === 1 ? $reason : 'validation_error',
    ];
}

/**
 * @param  array{suite: string, expected_case_count: int, identities: list<string>}  $expected
 * @return array<string, mixed>
 */
function verifySynthetic(string $xml, string $suite, int $status, array $expected, string $path): array
{
    file_put_contents($path, $xml);

    return verifyReport($path, $suite, $status, $expected);
}

$mode = $argv[1] ?? '';
$runId = null;
$phpunitExitCode = null;
$phpunitRan = false;
$phase = 'verification';
$phaseExitCode = 1;
try {
    if ($mode === '--self-test') {
        runSelfTest();
        exit(0);
    }
    if ($mode === '--transport' && count($argv) === 5 && ctype_digit($argv[4])) {
        $runId = $argv[3];
        $result = readTransport($argv[2], $runId, (int) $argv[4]);
        echo json_encode($result, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES).'
';
        exit($result['status'] === 'PASS' ? 0 : 1);
    }
    if ($mode !== '--junit' || ! in_array(count($argv), [5, 10], true) || ! ctype_digit($argv[4]) ||
        (int) $argv[4] > 255 || (count($argv) === 10 && $argv[5] !== '--emit')) {
        throw new RuntimeException('arguments_invalid');
    }
    $phpunitExitCode = (int) $argv[4];
    $phpunitRan = count($argv) === 10 ? filter_var($argv[9], FILTER_VALIDATE_BOOLEAN, FILTER_NULL_ON_FAILURE) : true;
    if ($phpunitRan === null) {
        throw new RuntimeException('arguments_invalid');
    }
    if (count($argv) === 10) {
        $runId = $argv[6];
        $phase = $argv[7];
        $phaseExitCode = ctype_digit($argv[8]) ? (int) $argv[8] : -1;
        if (preg_match('/^[a-z0-9]{16,32}$/D', $runId) !== 1 ||
            ! in_array($phase, ['complete', 'preparation', 'phpunit', 'verification'], true) || $phaseExitCode < 0 || $phaseExitCode > 255) {
            throw new RuntimeException('arguments_invalid');
        }
        if ($phpunitRan && ! in_array($phase, ['complete', 'phpunit', 'verification'], true)) {
            throw new RuntimeException('phase_invalid');
        }
        if (! $phpunitRan && ($phase !== 'preparation' || $phpunitExitCode !== 125)) {
            throw new RuntimeException('phase_invalid');
        }
        if ($phpunitRan && $phase === 'complete' && ($phpunitExitCode !== 0 || $phaseExitCode !== 0)) {
            throw new RuntimeException('phase_invalid');
        }
    }
    $result = verifyReport($argv[2], $argv[3], $phpunitRan ? $phpunitExitCode : 125, loadExpected(EXPECTED_MANIFEST));
    $result['phpunit_ran'] = $phpunitRan;
    $result['phpunit_exit_code'] = $phpunitExitCode;
    $result['phase'] = $phase;
    $result['phase_exit_code'] = $phaseExitCode;
    $result['run_id'] = $runId;
    $encoded = json_encode($result, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES);
    echo $runId === null ? $encoded.'
' : 'V27_JUNIT_RESULT:'.$runId.':'.base64_encode($encoded).'
';
} catch (Throwable $exception) {
    $result = failureResult($exception->getMessage(), $phpunitExitCode, $runId, $phpunitRan, $phase, $phaseExitCode);
    $encoded = json_encode($result, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES);
    if ($runId !== null && $mode === '--junit') {
        if ($phase === 'complete') {
            $result['phase'] = 'verification';
            $result['phase_exit_code'] = 1;
            $encoded = json_encode($result, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES);
        }
        echo 'V27_JUNIT_RESULT:'.$runId.':'.base64_encode($encoded).'
';
    } elseif ($mode === '--transport') {
        $transportFailure = failureResult('transport_invalid', 125, $runId, false, 'verification', 1);
        echo json_encode($transportFailure, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES).'
';
    } else {
        fwrite(STDERR, 'FAIL: JUnit validation rejected ('.$result['reason'].' at '.$exception->getLine().')
');
    }
    exit(1);
}
