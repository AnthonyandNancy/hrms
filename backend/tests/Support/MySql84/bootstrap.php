<?php

declare(strict_types=1);

use Tests\Support\MySql84\MySql84Environment;

require __DIR__.'/../../../vendor/autoload.php';

$details = MySql84Environment::assertRunnerEnvironment();

fwrite(STDERR, sprintf(
    "[mysql84-preflight] PASS version=%s database=%s session_time_zone=%s transaction_isolation=%s connection_id=%d\n",
    $details['version'],
    $details['database'],
    $details['session_time_zone'],
    $details['transaction_isolation'],
    $details['connection_id'],
));
