<?php
/** R26 read-only lexical source inventory. Never boot Laravel or open a DB. */
declare(strict_types=1);
$root = realpath($argv[1] ?? '.');
if ($root === false || !is_file($root.'/AGENTS.md')) { throw new RuntimeException('Repository root not found'); }
$paths = json_decode(stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
$lf = chr(10);
$bs = preg_quote(chr(92), '~');
$rows = [];
function markers(string $text, string $pattern, int $start): array {
    preg_match_all($pattern, $text, $matches, PREG_OFFSET_CAPTURE);
    return array_map(fn ($m) => ['line' => $start + substr_count(substr($text, 0, $m[1]), chr(10)), 'marker' => $m[0]], $matches[0]);
}
foreach ($paths as $path) {
    $absolute = realpath($root.'/'.$path);
    if ($absolute === false || !str_starts_with($absolute, $root.DIRECTORY_SEPARATOR)) { throw new RuntimeException('Invalid source path'); }
    $text = file_get_contents($absolute);
    if ($text === false) { throw new RuntimeException('Unreadable source file'); }
    $row = ['path' => $path, 'sha256' => hash('sha256', $text), 'bytes' => strlen($text), 'lines' => substr_count($text, $lf) + (str_ends_with($text, $lf) ? 0 : 1), 'complete_bytes_read' => true, 'namespace' => null, 'classes' => [], 'imports' => [], 'properties' => [], 'methods' => []];
    preg_match_all('~^use ([^;{]+);~m', $text, $imports, PREG_OFFSET_CAPTURE);
    foreach ($imports[1] as $import) {
        $parts = preg_split('~[[:space:]]+as[[:space:]]+~', trim($import[0]));
        $segments = explode(chr(92), $parts[0]);
        $row['imports'][] = ['class' => $parts[0], 'alias' => $parts[1] ?? end($segments), 'line' => substr_count(substr($text, 0, $import[1]), $lf) + 1];
    }
    preg_match_all('~(public|private|protected)[[:space:]]+(?:readonly[[:space:]]+)?([A-Za-z_][A-Za-z0-9_'.$bs.']*)[[:space:]]+[$]([A-Za-z_][A-Za-z0-9_]*)~', $text, $properties, PREG_SET_ORDER);
    foreach ($properties as $property) { $row['properties'][$property[3]] = $property[2]; }
    $tokens = token_get_all($text);
    $flat = []; $offset = 0; $line = 1;
    foreach ($tokens as $token) {
        $value = is_array($token) ? $token[1] : $token;
        $flat[] = ['id' => is_array($token) ? $token[0] : null, 'text' => $value, 'start' => $offset, 'line' => $line];
        $offset += strlen($value); $line += substr_count($value, $lf);
    }
    $total = count($flat); $class = null; $classKind = null;
    for ($i = 0; $i < $total; $i++) {
        $token = $flat[$i];
        if ($token['id'] === T_NAMESPACE) {
            $namespace = '';
            for ($j = $i + 1; $j < $total && !in_array($flat[$j]['text'], [';', '{'], true); $j++) { $namespace .= $flat[$j]['text']; }
            $row['namespace'] = trim($namespace);
        }
        if (in_array($token['id'], [T_CLASS, T_INTERFACE, T_TRAIT, T_ENUM], true)) {
            $j = $i + 1;
            while ($j < $total && in_array($flat[$j]['id'], [T_WHITESPACE, T_COMMENT, T_DOC_COMMENT], true)) { $j++; }
            if ($j < $total && $flat[$j]['id'] === T_STRING) {
                $class = ($row['namespace'] === null ? '' : $row['namespace'].chr(92)).$flat[$j]['text'];
                $classKind = token_name($token['id']);
                $row['classes'][] = ['name' => $class, 'kind' => $classKind, 'line' => $token['line']];
            }
        }
        if ($token['id'] !== T_FUNCTION) { continue; }
        $j = $i + 1;
        while ($j < $total && (in_array($flat[$j]['id'], [T_WHITESPACE, T_COMMENT, T_DOC_COMMENT], true) || $flat[$j]['text'] === '&')) { $j++; }
        if ($j >= $total || $flat[$j]['id'] !== T_STRING) { continue; }
        $name = $flat[$j]['text']; $parenDepth = 0; $opened = false; $endHeader = $j;
        for ($j++; $j < $total; $j++) {
            if ($flat[$j]['text'] === '(') { $parenDepth++; $opened = true; }
            if ($flat[$j]['text'] === ')') { $parenDepth--; }
            if ($opened && $parenDepth === 0 && in_array($flat[$j]['text'], ['{', ';'], true)) { $endHeader = $j; break; }
        }
        if ($j >= $total) { throw new RuntimeException('Method parse failed: '.$path.'::'.$name); }
        $end = $j;
        if ($flat[$j]['text'] === '{') {
            $depth = 1;
            for ($k = $j + 1; $k < $total; $k++) {
                if ($flat[$k]['text'] === '{' || in_array($flat[$k]['id'], [T_CURLY_OPEN, T_DOLLAR_OPEN_CURLY_BRACES], true)) { $depth++; }
                if ($flat[$k]['text'] === '}') { $depth--; }
                if ($depth === 0) { $end = $k; break; }
            }
            if ($depth !== 0) { throw new RuntimeException('Unbalanced method: '.$path.'::'.$name); }
        }
        $body = substr($text, $token['start'], $flat[$end]['start'] + strlen($flat[$end]['text']) - $token['start']);
        $prefixStart = $i - 1;
        while ($prefixStart >= 0 && !in_array($flat[$prefixStart]['text'], [';', '}', '{'], true)) { $prefixStart--; }
        $prefix = substr($text, $flat[$prefixStart + 1]['start'], $token['start'] - $flat[$prefixStart + 1]['start']);
        $visibility = str_contains($prefix, 'private') ? 'private' : (str_contains($prefix, 'protected') ? 'protected' : 'public');
        $method = ['class' => $class, 'class_kind' => $classKind, 'name' => $name, 'visibility' => $visibility, 'static' => str_contains($prefix, 'static'), 'start_line' => $token['line'], 'end_line' => $flat[$end]['line'] + substr_count($flat[$end]['text'], $lf), 'signature' => trim(substr($text, $token['start'], $flat[$endHeader]['start'] - $token['start'])), 'abstract' => $flat[$endHeader]['text'] === ';', 'calls' => [], 'validation_rules' => [], 'reasons' => []];
        preg_match_all('~[$]this->([A-Za-z_][A-Za-z0-9_]*)->([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*[(]~', $body, $calls, PREG_SET_ORDER | PREG_OFFSET_CAPTURE);
        foreach ($calls as $call) { $method['calls'][] = ['kind' => 'property', 'receiver' => $call[1][0], 'method' => $call[2][0], 'line' => $token['line'] + substr_count(substr($body, 0, $call[0][1]), $lf)]; }
        preg_match_all('~[$]this->([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*[(]~', $body, $calls, PREG_SET_ORDER | PREG_OFFSET_CAPTURE);
        foreach ($calls as $call) { $method['calls'][] = ['kind' => 'self', 'receiver' => $class, 'method' => $call[1][0], 'line' => $token['line'] + substr_count(substr($body, 0, $call[0][1]), $lf)]; }
        preg_match_all('~([A-Za-z_][A-Za-z0-9_'.$bs.']*)::([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*[(]~', $body, $calls, PREG_SET_ORDER | PREG_OFFSET_CAPTURE);
        foreach ($calls as $call) { $method['calls'][] = ['kind' => 'static', 'receiver' => $call[1][0], 'method' => $call[2][0], 'line' => $token['line'] + substr_count(substr($body, 0, $call[0][1]), $lf)]; }
        preg_match_all("~['\"]([A-Za-z_][A-Za-z0-9_.*-]*)['\"][[:space:]]*=>[[:space:]]*['\"]((?:required|nullable|sometimes|integer|string|date|array|numeric|boolean|email|file|mimes|exists|in|regex|min|max|unique|present|prohibited|date_format)[^'\"]*)['\"]~", $body, $rules, PREG_SET_ORDER | PREG_OFFSET_CAPTURE);
        foreach ($rules as $rule) { $method['validation_rules'][] = ['field' => $rule[1][0], 'rule' => $rule[2][0], 'line' => $token['line'] + substr_count(substr($body, 0, $rule[0][1]), $lf)]; }
        preg_match_all("~['\"]reason['\"][[:space:]]*=>[[:space:]]*['\"]([A-Z][A-Z0-9_]+)['\"]~", $body, $reasons, PREG_SET_ORDER | PREG_OFFSET_CAPTURE);
        foreach ($reasons as $reason) { $method['reasons'][] = ['reason' => $reason[1][0], 'line' => $token['line'] + substr_count(substr($body, 0, $reason[0][1]), $lf)]; }
        $method['transactions'] = markers($body, '~DB::transaction|beginTransaction[(]|rollBack[(]|(?<![A-Za-z])commit[(]~', $token['line']);
        $method['locks'] = markers($body, '~lockForUpdate[(]|sharedLock[(]|withoutOverlapping[(]|ShouldBeUnique~', $token['line']);
        $method['async'] = markers($body, '~afterCommit[(]|::dispatch[(]|dispatch[(]|dispatchSync[(]|->delay[(]|->onQueue[(]|->onConnection[(]~', $token['line']);
        $method['errors'] = markers($body, '~throw new [A-Za-z_][A-Za-z0-9_'.$bs.']*|abort[(][0-9]+|ApiResponse::error[(]~', $token['line']);
        $method['side_effects'] = markers($body, '~->save[(]|->update[(]|->delete[(]|->create[(]|::create[(]|->insert[(]|->upsert[(]|->forceFill[(]|->record[(]|->append[(]|->put[(]|->writeStream[(]~', $token['line']);
        $method['sensitive_io'] = markers($body, '~DB::table[(]|->table[(]|Storage::|Crypt::|hash_hmac[(]|fopen[(]|file_get_contents[(]|file_put_contents[(]|Process::|shell_exec[(]|exec[(]~', $token['line']);
        preg_match_all("~['\"]([A-Z][A-Z0-9_]{2,70})['\"]~", $body, $constants);
        $method['constants'] = array_values(array_unique($constants[1]));
        $row['methods'][] = $method;
    }
    $row['file_transactions'] = markers($text, '~DB::transaction|beginTransaction[(]|rollBack[(]~', 1);
    $row['file_async'] = markers($text, '~ShouldQueue|ShouldBeUnique|afterCommit[(]|::dispatch[(]|->delay[(]|Schedule::~', 1);
    $rows[] = $row;
}
echo json_encode($rows, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
