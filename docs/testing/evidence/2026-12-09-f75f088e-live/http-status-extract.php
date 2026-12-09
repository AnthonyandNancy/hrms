<?php

declare(strict_types=1);

// Parse JSON containing Git blobs. Do not load app code or run a controller.
use PhpParser\Node;
use PhpParser\Node\Expr;
use PhpParser\Node\Stmt;
use PhpParser\NodeTraverser;
use PhpParser\NodeVisitor\NameResolver;
use PhpParser\ParserFactory;

spl_autoload_register(static function (string $class): void {
    if (str_starts_with($class, 'PhpParser\\')) {
        $file = 'backend/vendor/nikic/php-parser/lib/'.str_replace('\\', '/', $class).'.php';
        if (is_file($file)) {
            require $file;
        }
    }
});

function ident(mixed $value): ?string
{
    return $value instanceof Node\Identifier || $value instanceof Node\Name ? $value->toString() : null;
}

function integer(mixed $n): ?int
{
    return $n instanceof Node\Scalar\Int_ ? $n->value : null;
}

function hasOpaqueCallArguments(array $args): bool
{
    foreach ($args as $arg) {
        if (! $arg instanceof Node\Arg || $arg->unpack) {
            return true;
        }
    }

    return false;
}

function argument(array $args, int $at, string $name): ?Node\Expr
{
    foreach ($args as $i => $arg) {
        if ($arg instanceof Node\Arg && (ident($arg->name) === $name || ($arg->name === null && $i === $at))) {
            return $arg->value;
        }
    }

    return null;
}

// Collect method-level returns only. A return from a callback, nested function,
// arrow or anonymous class is not the route method's returned response.
function returns(Node $n, array $parents = []): iterable
{
    if ($n instanceof Stmt\Return_) {
        yield [$n, $parents];

        return;
    }
    if ($n instanceof Node\FunctionLike || $n instanceof Stmt\ClassLike) {
        return;
    }
    if (in_array($n->getType(), [
        'Stmt_If', 'Stmt_ElseIf', 'Stmt_Else', 'Stmt_TryCatch', 'Stmt_Catch', 'Stmt_Finally',
        'Stmt_Switch', 'Stmt_Case', 'Stmt_For', 'Stmt_Foreach', 'Stmt_While', 'Stmt_Do',
    ], true)) {
        $parents[] = $n->getType().':'.$n->getStartLine();
    }
    foreach ($n->getSubNodeNames() as $key) {
        $value = $n->$key;
        foreach (is_array($value) ? $value : [$value] as $child) {
            if ($child instanceof Node) {
                yield from returns($child, $parents);
            }
        }
    }
}

function helperRules(Stmt\Class_ $class): array
{
    $verify = static function (bool $condition): void {
        if (! $condition) {
            throw new LogicException('Pinned ApiResponse factory shape changed; review before recomputing');
        }
    };
    $params = static fn (Stmt\ClassMethod $m): array => array_map(
        static fn (Node\Param $p) => $p->var->name,
        $m->params,
    );
    $onlyReturn = static function (?Stmt\ClassMethod $m) use ($verify): Expr {
        $verify($m !== null && $m->isStatic() && count($m->stmts ?? []) === 1
            && $m->stmts[0] instanceof Stmt\Return_ && $m->stmts[0]->expr instanceof Expr);

        return $m->stmts[0]->expr;
    };
    $makeMethod = $class->getMethod('make');
    $make = $onlyReturn($makeMethod);
    $verify($makeMethod->isPrivate() && $params($makeMethod) === ['code', 'message', 'status', 'data']
        && $make instanceof Expr\New_ && ident($make->class) === 'Illuminate\\Http\\JsonResponse'
        && ! hasOpaqueCallArguments($make->args));
    $status = argument($make->args, 1, 'status');
    $verify($status instanceof Expr\Variable && $status->name === 'status');

    $result = [];
    foreach (['ok', 'created', 'accepted', 'error'] as $name) {
        $method = $class->getMethod($name);
        $expr = $onlyReturn($method);
        $verify($method->isPublic() && $expr instanceof Expr\StaticCall && ident($expr->class) === 'self'
            && ident($expr->name) === 'make' && ! hasOpaqueCallArguments($expr->args));
        $arg = argument($expr->args, 2, 'status');
        $row = ['line' => $expr->getStartLine()];
        if ($arg instanceof Node\Scalar\Int_) {
            $row['fixed'] = $arg->value;
        } else {
            $verify($arg instanceof Expr\Variable && $arg->name === 'status');
            $key = array_search('status', $params($method), true);
            $verify(is_int($key));
            $row['index'] = $key;
            $row['omitted'] = integer($method->params[$key]->default);
        }
        $result[$name] = $row;
    }

    return $result;
}

function resultLeaves(?Expr $n, array $helpers, array $branches = []): iterable
{
    if ($n instanceof Expr\Ternary || $n instanceof Expr\Match_) {
        if ($n instanceof Expr\Ternary) {
            $arms = [$n->if ?? $n->cond, $n->else];
        } else {
            $arms = array_map(static fn (Node\MatchArm $arm) => $arm->body, $n->arms);
        }
        foreach ($arms as $i => $arm) {
            yield from resultLeaves($arm, $helpers, [...$branches, $n->getType().':'.$n->getStartLine().'#'.($i + 1)]);
        }

        return;
    }

    $kind = $n?->getType() ?? 'NO_VALUE';
    $status = null;
    $basis = 'UNRESOLVED_EXPRESSION';
    $helperLine = null;
    if ($n instanceof Expr\StaticCall && ident($n->class) === 'App\\Shared\\ApiResponse') {
        $name = ident($n->name);
        $kind = 'ApiResponse::'.($name ?? '{dynamic}');
        if ($name !== null && isset($helpers[$name]) && ! hasOpaqueCallArguments($n->args)) {
            $rule = $helpers[$name];
            $helperLine = $rule['line'];
            if (isset($rule['fixed'])) {
                $status = $rule['fixed'];
                $basis = 'FACTORY_FIXED';
            } else {
                $arg = argument($n->args, $rule['index'], 'status');
                $status = $arg === null ? $rule['omitted'] : integer($arg);
                $basis = $status === null ? 'UNRESOLVED_STATUS_ARGUMENT' : ($arg === null ? 'FACTORY_DEFAULT' : 'EXPLICIT_STATUS_ARGUMENT');
            }
        }
    } elseif ($n instanceof Expr\MethodCall) {
        $name = ident($n->name);
        if ($n->var instanceof Expr\Variable && $n->var->name === 'this') {
            $kind = 'self_method:'.($name ?? '{dynamic}');
        } elseif ($n->var instanceof Expr\FuncCall && in_array(ident($n->var->name), ['response', 'Illuminate\\Support\\response'], true)
            && $n->var->args === []) {
            $kind = 'response()->'.($name ?? '{dynamic}');
        }
    } elseif ($n instanceof Expr\New_) {
        $kind = 'new:'.(ident($n->class) ?? '{dynamic}');
        if (in_array(ident($n->class), ['Illuminate\\Http\\JsonResponse', 'Symfony\\Component\\HttpFoundation\\JsonResponse'], true)
            && ! hasOpaqueCallArguments($n->args)) {
            $status = integer(argument($n->args, 1, 'status'));
            $basis = $status === null ? 'UNRESOLVED_STATUS_ARGUMENT' : 'EXPLICIT_STATUS_ARGUMENT';
        }
    }

    yield [
        'expression_line' => $n?->getStartLine(),
        'expression' => $kind, 'status' => $status, 'basis' => $basis, 'factory_line' => $helperLine,
        'expression_branches' => $branches,
    ];
}

$input = json_decode(stream_get_contents(STDIN), true, 512, JSON_THROW_ON_ERROR);
$parser = (new ParserFactory)->createForNewestSupportedVersion();
$traverser = new NodeTraverser(new NameResolver());
$methods = [];
$rules = null;
// Parse the factory first, then each controller one at a time.
foreach ($input['sources'] as $file => $source) {
    $classNodes = $traverser->traverse($parser->parse($source));
    $namespaceNodes = array_values(array_filter($classNodes, static fn ($node) => $node instanceof Stmt\Namespace_));
    foreach ($namespaceNodes as $namespace) {
        foreach ($namespace->stmts as $class) {
            if (! $class instanceof Stmt\ClassLike || $class->name === null) {
                continue;
            }
            $className = $class->namespacedName->toString();
            if ($className === 'App\\Shared\\ApiResponse') {
                $rules = helperRules($class);
            }
            if ($rules === null) {
                throw new LogicException('ApiResponse factory already required when scanning handlers');
            }
            foreach ($class->getMethods() as $method) {
                $anchor = $className.'@'.$method->name->toString();
                if (! isset($input['targets'][$anchor])) {
                    continue;
                }
                if (isset($methods[$anchor])) {
                    throw new LogicException('Nonunique locked source handler: '.$anchor);
                }
                $record = ['file' => $file, 'line' => $method->getStartLine(), 'end_line' => $method->getEndLine(), 'returns' => [], 'sole_throw' => null];
                $statements = $method->stmts ?? [];
                if (count($statements) === 1 && $statements[0] instanceof Stmt\Expression && $statements[0]->expr instanceof Expr\Throw_) {
                    $throw = $statements[0]->expr;
                    $record['sole_throw'] = ['line' => $throw->getStartLine(),
                        'new_exception_class' => $throw->expr instanceof Expr\New_ ? ident($throw->expr->class) : null];
                }
                foreach ($statements as $statement) {
                    foreach (returns($statement) as [$ret, $parents]) {
                        foreach (resultLeaves($ret->expr, $rules) as $row) {
                            $record['returns'][] = ['return_line' => $ret->getStartLine(), 'statement_branches' => $parents, ...$row];
                        }
                    }
                }
                $methods[$anchor] = $record;
            }
        }
    }
}

echo json_encode(['factory_rules' => $rules, 'methods' => $methods], JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES), "\n";
