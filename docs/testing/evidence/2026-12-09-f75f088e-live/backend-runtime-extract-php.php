<?php

spl_autoload_register(function($c) {
    if (str_starts_with($c, "PhpParser\\")) {
        $p = 'backend/vendor/nikic/php-parser/lib/'.str_replace('\\','/',$c).'.php';
        if (is_file($p)) { require $p; }
    }
});
use PhpParser\Node;
use PhpParser\Node\Expr as E;
use PhpParser\Node\Stmt as S;
use PhpParser\Node\Scalar as V;
use PhpParser\NodeFinder;
use PhpParser\NodeTraverser;
use PhpParser\NodeVisitor\NameResolver;
$parser=(new PhpParser\ParserFactory)->createForNewestSupportedVersion();
$finder=new NodeFinder;
$files=json_decode(stream_get_contents(STDIN),true,512,JSON_THROW_ON_ERROR);
function at($file,$node) { return ['file'=>$file,'line'=>$node->getStartLine(),'end_line'=>$node->getEndLine()]; }
function ident($n) { return ($n instanceof Node\Identifier || $n instanceof Node\Name) ? $n->toString() : null; }
function val($n,$consts=[]) {
    if ($n instanceof E\Variable && is_string($n->name)) return $consts['var:'.$n->name]??null;
    if ($n instanceof V\String_ || $n instanceof V\Int_ || $n instanceof V\Float_) return $n->value;
    if ($n instanceof E\ConstFetch) return match(strtolower($n->name->toString())) {'true'=>true,'false'=>false, 'null'=>null, default=>null};
    if ($n instanceof E\ClassConstFetch) {
        if (ident($n->name)==='class') return ident($n->class);
        if (ident($n->class)==='self' && isset($consts[ident($n->name)])) return $consts[ident($n->name)];
    }
    if ($n instanceof E\Array_) {
        $r=[];
        foreach ($n->items as $item) {
            if ($item->key) $r[val($item->key,$consts) ?? '{dynamic_key}']=val($item->value,$consts);
            else $r[]=val($item->value,$consts);
        }
        return $r;
    }
    if ($n instanceof E\BinaryOp\Concat) {
        $a=val($n->left,$consts); $b=val($n->right,$consts);
        if (is_string($a) && is_string($b)) return $a.$b;
    }
    return null;
}
function arg($n,$i=0) { return $n->args[$i]->value ?? null; }
function typeNames($t) {
    if ($t instanceof Node\NullableType) return typeNames($t->type);
    if ($t instanceof Node\UnionType || $t instanceof Node\IntersectionType) return array_merge(...array_map('typeNames',$t->types));
    if ($t instanceof Node\Identifier || $t instanceof Node\Name) return [$t->toString()];
    return [];
}
function params($method) {
    $r=[];
    foreach ($method->params as $p) {
        if ($p->var instanceof E\Variable && is_string($p->var->name)) {
            $r[$p->var->name]=['types'=>typeNames($p->type), 'has_default'=>$p->default!==null, 'nullable'=>$p->type instanceof Node\NullableType || in_array('null',typeNames($p->type),true), 'line'=>$p->getStartLine()];
        }
    }
    return $r;
}
function chain($expr) {
    if ($expr instanceof E\MethodCall) { $parts=chain($expr->var); if ($parts) $parts[]=$expr; return $parts; }
    if ($expr instanceof E\StaticCall && ident($expr->class)==='Illuminate\Support\Facades\Route') return [$expr];
    return [];
}
function routeRows($nodes,$path,$prefix=[],$mw=[],$nm='',$groups=[],$env=[]) {
    $ret=[];
    foreach ($nodes as $node) {
        if ($node instanceof S\Foreach_ && $node->valueVar instanceof E\Variable && is_string($node->valueVar->name) && $node->expr instanceof E\Array_) {
            foreach (val($node->expr,$env) as $x) {
                $ret=array_merge($ret,routeRows($node->stmts,$path,$prefix,$mw,$nm,[...$groups,$node->getStartLine()], [...$env, 'var:'.$node->valueVar->name=>$x]));
            }
            continue;
        }
        if (! $node instanceof S\Expression) continue;
        $ch=chain($node->expr);
        if (!$ch) continue;
        $row=['method'=>null,'local_uri'=>null,'name'=>null,'action'=>null,'middleware'=>$mw,'without_middleware'=>[],'constraints'=>[], 'route_defaults'=>[], 'source'=>at($path,$ch[0]),'expression_end'=>$node->getEndLine(),'groups'=>$groups,'unresolved'=>[]];
        $localPrefixes=$prefix; $namePrefix=$nm; $group=null;
        foreach ($ch as $n) {
            $op=ident($n->name);
            $one=val(arg($n),$env);
            if (in_array(strtolower($op??''),['get','post','put','patch','delete','options','head','match','any'],true)) {
                $row['method']=strtoupper($op);
                $row['local_uri']=$one;
                $a=val(arg($n,1),$env);
                $row['action']=is_array($a) ? implode('@',$a) : $a;
                if (!is_string($row['local_uri']) || !is_string($row['action'])) $row['unresolved'][]=['kind'=>'route','line'=>$n->getStartLine()];
            } elseif ($op==='group') {
                $group=arg($n); 
                if (!$group instanceof E\Closure) $row['unresolved'][]=['kind'=>'group','line'=>$n->getStartLine()];
            } elseif ($op==='prefix') {
                if (is_string($one)) $localPrefixes[]=$one;
                else $row['unresolved'][]=['kind'=>'prefix','line'=>$n->getStartLine()];
            } elseif ($op==='middleware' || $op==='withoutMiddleware') {
                $key=$op==='middleware'?'middleware':'without_middleware';
                $elements=is_array($one)?$one:[$one];
                foreach ($elements as $e) {
                    if (is_string($e)) $row[$key][]=$e;
                    else $row['unresolved'][]=['kind'=>$op,'line'=>$n->getStartLine()];
                }
            } elseif ($op==='name' && is_string($one)) {
                $row['name']=$namePrefix.$one;
            } elseif ($op==='defaults' && is_string($one)) {
                $row['route_defaults'][$one]=val(arg($n,1),$env);
            } elseif (str_starts_with($op??'','where')) {
                $names=is_array($one)?$one:[$one];
                foreach ($names as $key=>$v) {
                    $row['constraints'][]=['kind'=>$op,'field'=>is_string($key)?$key:$v,'pattern'=>is_string($key)?$v:($op==='where'?val(arg($n,1)):null),'line'=>$n->getStartLine()];
                }
            } else {
                $row['unresolved'][]=['kind'=>$op,'line'=>$n->getStartLine()];
            }
        }
        if ($group instanceof E\Closure) {
            $ret=array_merge($ret,routeRows($group->stmts,$path,$localPrefixes,$row['middleware'],$row['name']??$namePrefix,[...$groups,$ch[0]->getStartLine()],$env));
        } else {
            $row['uri']='/'.implode('/',array_values(array_filter(array_map(fn($p)=>trim((string)$p,'/'),[...$localPrefixes,$row['local_uri']]),fn($p)=>$p!=='')));
            $ret[]=$row;
        }
    }
    return $ret;
}
function cliSpec($s,$line) {
    if (!is_string($s) || !preg_match('/^\s*([^\s{]+)/',$s,$m)) return null;
    $args=[];
    preg_match_all('/\{\s*(--)?([\w-]+)([^}:\r\n]*)/',$s,$all,PREG_SET_ORDER);
    foreach ($all as $a) {
        $x=$a[3];
        $args[]=['name'=>($a[1]??'').$a[2],'kind'=>($a[1]??'')==='--'?'option':'argument','has_default'=>preg_match('/=\s*[^*\s]/',$x)===1,'optional'=>str_contains($x,'?') || str_contains($x,'=') || ($a[1]??'')==='--','variadic'=>str_contains($x,'*')];
    }
    return ['name'=>$m[1],'line'=>$line,'arguments_and_options'=>$args];
}
function ruleLabel($n) {
    if ($n instanceof V\String_) return ['kind'=>'string_rule','name'=>$n->value];
    if ($n instanceof E\New_) return ['kind'=>'rule_class','name'=>ident($n->class)];
    if ($n instanceof E\StaticCall) return ['kind'=>'static_rule','name'=>ident($n->class).'::'.ident($n->name)];
    if ($n instanceof E\MethodCall) {
        $inner=ruleLabel($n->var);
        return ['kind'=>'rule_chain','name'=>($inner['name']??''). '->'.ident($n->name)];
    }
    if ($n instanceof E\Closure || $n instanceof E\ArrowFunction) return ['kind'=>'closure_rule','name'=>null];
    return ['kind'=>'dynamic_rule','name'=>$n?->getType()];
}
function ruleKeys($n,$kind,$line,$assigns) {
    if ($n instanceof E\Variable && is_string($n->name)) {
        $c=array_filter($assigns[$n->name]??[],fn($a)=>$a->getStartLine()<=$line);
        if ($c) $n=end($c)->expr;
    }
    $r=[];
    if ($n instanceof E\Match_) {
        foreach ($n->arms as $arm) array_push($r,...ruleKeys($arm->body,$kind,$line,$assigns));
        return $r;
    }
    if ($n instanceof E\Ternary) {
        return array_merge(ruleKeys($n->if,$kind,$line,$assigns),ruleKeys($n->else,$kind,$line,$assigns));
    }
    if (!$n instanceof E\Array_) return [['kind'=>$kind,'field'=>null,'line'=>$line,'dynamic'=>true]];
    foreach ($n->items as $item) {
        $field=val($item->key);
        $vs=$item->value instanceof E\Array_ ? array_map(fn($i)=>$i->value,$item->value->items) : [$item->value];
        $r[]=['kind'=>$kind,'field'=>is_string($field)?$field:null,'line'=>$item->getStartLine(),'call_line'=>$line,'dynamic'=>!is_string($field),'rules'=>array_map('ruleLabel',$vs)];
    }
    return $r;
}
function accessor($expr,$vars) {
    if ($expr instanceof E\Variable && is_string($expr->name)) return $vars[$expr->name]??[];
    if ($expr instanceof E\PropertyFetch && $expr->var instanceof E\Variable && $expr->var->name==='this') return $vars['this.'.ident($expr->name)]??[];
    if ($expr instanceof E\New_) return array_filter([ident($expr->class)]);
    if ($expr instanceof E\FuncCall && ident($expr->name)==='app') return array_filter([val(arg($expr))]);
    if ($expr instanceof E\FuncCall && ident($expr->name)==='request') return ['Illuminate\Http\Request'];
    return [];
}
function isReq($types) {
    foreach ($types as $t) if (preg_match('/Request$/',$t) && (str_contains($t,'\Requests\\') || str_starts_with($t,'Illuminate\\') || str_starts_with($t,'Symfony\\'))) return true;
    return false;
}
function methodData($m,$class,$file,$props,$form,$finder) {
    $p=params($m); $vars=$props;
    $vars['this']=[$class];
    foreach ($p as $k=>$v) $vars[$k]=$v['types'];
    $as=[];
    foreach ($finder->findInstanceOf($m->stmts??[],E\Assign::class) as $n) {
        if ($n->var instanceof E\Variable && is_string($n->var->name)) {
            $as[$n->var->name][]=$n;
            if (($types=accessor($n->expr,$vars))) $vars[$n->var->name]=array_unique([...($vars[$n->var->name]??[]),...$types]);
        }
    }
    $in=[]; $calls=[]; $unresolved=[];
    $inputFunctions=['input','post','query','header','cookie','route','file','hasFile','boolean','integer','float','string','date','enum','enums','collect','array','has','hasAny','filled','anyFilled','missing','only','except','all','allFiles','keys','safe','validated','server','get','validate','validateWithBag','json'];
    foreach ($finder->find($m->stmts??[],fn($n)=> $n instanceof E\MethodCall || $n instanceof E\NullsafeMethodCall || $n instanceof E\StaticCall || $n instanceof E\FuncCall || $n instanceof E\PropertyFetch || $n instanceof E\ArrayDimFetch || $n instanceof E\New_) as $n) {
        $line=$n->getStartLine();
        if ($n instanceof E\MethodCall || $n instanceof E\NullsafeMethodCall) {
            $name=ident($n->name);
            $types=accessor($n->var,$vars);
            if (!$name) { if (isReq($types)) $in[]=['kind'=>'dynamic_request_method','field'=>null,'line'=>$line,'dynamic'=>true]; continue; }
            if ((isReq($types) || ($form && $types===[$class])) && in_array($name,$inputFunctions,true)) {
                if (in_array($name,['validate','validateWithBag'],true)) {
                    array_push($in,...ruleKeys(arg($n,$name==='validateWithBag'?1:0),$name,$line,$as));
                } else {
                    $a=val(arg($n));
                    if (!is_array($a)) $a=[$a];
                    foreach ($a as $f) $in[]=['kind'=>$name,'field'=>is_string($f)?$f:null,'line'=>$line,'dynamic'=>!is_string($f) && count($n->args)>0];
                }
            }
            foreach ($types as $t) if (str_starts_with($t,'App\\') && !isReq([$t])) $calls[]=['target'=>$t.'@'.$name,'line'=>$line,'kind'=>'method_call'];
            foreach ($n->args as $a) if (isReq(accessor($a->value??null,$vars))) {
                if (!$types) $unresolved[]=['call'=>$name,'line'=>$line,'kind'=>'request_forward_unknown_receiver'];
                elseif ($types!==[$class] && !isReq($types)) $unresolved[]=['call'=>$name,'line'=>$line,'kind'=>'request_forward_other_receiver'];
            }
        } elseif ($n instanceof E\StaticCall) {
            $name=ident($n->name); $t=ident($n->class);
            if (in_array($t,['self','static'],true)) $t=$class;
            if (($t==='Illuminate\Support\Facades\Validator' || str_ends_with($t??'','\Validator')) && $name==='make') {
                array_push($in,...ruleKeys(arg($n,1),'validator_make',$line,$as));
            }
            if ((str_starts_with($t??'','App\\') || in_array($t,['Illuminate\Support\Facades\Artisan','Illuminate\Support\Facades\Queue','Illuminate\Support\Facades\Bus','Illuminate\Support\Facades\Schedule','Illuminate\Support\Facades\Event'],true)) && $name) {
                $item=['target'=>$t.'@'.$name,'line'=>$line,'kind'=>'static_call'];
                if ($t==='Illuminate\Support\Facades\Artisan' && in_array($name,['call','callSilent','queue'],true) && is_string(val(arg($n)))) $item['command']=val(arg($n));
                $calls[]=$item;
            }
        } elseif ($n instanceof E\FuncCall && ident($n->name)==='request' && $n->args) {
            $a=val(arg($n));
            $in[]=['kind'=>'request_helper','field'=>is_string($a)?$a:null,'line'=>$line,'dynamic'=>!is_string($a)];
        } elseif ($n instanceof E\New_ && str_starts_with(ident($n->class)??'', 'App\\')) {
            $calls[]=['target'=>ident($n->class).'@__construct','line'=>$line,'kind'=>'new'];
        } elseif ($n instanceof E\ArrayDimFetch && isReq(accessor($n->var,$vars))) {
            $a=val($n->dim);
            $in[]=['kind'=>'request_array_key','field'=>is_string($a)?$a:null,'line'=>$line,'dynamic'=>!is_string($a)];
        } elseif ($n instanceof E\PropertyFetch && isReq(accessor($n->var,$vars)) && !in_array(ident($n->name),['attributes','query','headers','server','cookies','files','request'],true)) {
            $a=ident($n->name);
            $in[]=['kind'=>'request_property','field'=>$a,'line'=>$line,'dynamic'=>!is_string($a)];
        }
    }
    if ($form && $m->name->toString()==='rules') {
        foreach ($finder->findInstanceOf($m->stmts??[],S\Return_::class) as $r) array_push($in,...ruleKeys($r->expr,'form_request_rules',$r->getStartLine(),$as));
    }
    return ['source'=>at($file,$m),'parameters'=>(object)$p,'return_types'=>typeNames($m->returnType),'visibility'=>$m->isPublic()?'public':($m->isProtected()?'protected':'private'), 'input'=>$in,'calls'=>$calls,'unresolved_request_forward'=>$unresolved];
}
$out=['classes'=>[],'routes'=>[],'provider_bindings'=>[],'command_registrations'=>[],'console_closures'=>[],'errors'=>[],'scheduler_candidates'=>[],'special_registrations'=>[]];
foreach ($files as $file=>$source) {
    try {
        $ast=$parser->parse($source);
        $tr=new NodeTraverser(new NameResolver(null,['preserveOriginalNames'=>true]));
        $ast=$tr->traverse($ast);
    } catch (\Throwable $ex) { $out['errors'][]=['file'=>$file,'type'=>get_class($ex)]; continue; }
    if ($file==='backend/routes/api.php') $out['routes']=routeRows($ast,$file,['v1']);
    if (str_starts_with($file,'backend/routes/') || str_starts_with($file,'backend/bootstrap/')) {
        foreach ($finder->find($ast,fn($n)=>$n instanceof E\MethodCall || $n instanceof E\StaticCall) as $call) {
            $name=ident($call->name);
            if ($name==='withCommands') foreach (val(arg($call))??[] as $c) $out['command_registrations'][]=['class'=>$c,'kind'=>'bootstrap_explicit','source'=>at($file,$call)];
            if ($name==='command' && $call instanceof E\StaticCall && ident($call->class)==='Illuminate\Support\Facades\Artisan') {
                $out['console_closures'][]=['source'=>at($file,$call),'cli'=>cliSpec(val(arg($call)),$call->getStartLine())];
            }
        }
    }
    foreach ($finder->find($ast,fn($n)=>$n instanceof E\MethodCall || $n instanceof E\StaticCall) as $call) {
        $name=ident($call->name);
        if ($name==='withSchedule' || ($call instanceof E\StaticCall && ident($call->class)==='Illuminate\Console\Scheduling\Schedule') || ($call instanceof E\MethodCall && $call->var instanceof E\Variable && $call->var->name==='schedule' && in_array($name,['call','command','exec','job','event'],true))) {
            $out['scheduler_candidates'][]=['source'=>at($file,$call),'call'=>$name];
        }
    }
    foreach ($finder->findInstanceOf($ast,S\ClassLike::class) as $cls) {
        $c=($cls->namespacedName??null)?->toString();
        if (!$c) continue;
        $parent=$cls instanceof S\Class_ ? ident($cls->extends) : null;
        $implements=$cls instanceof S\Class_ ? array_values(array_filter(array_map('ident',$cls->implements))) : [];
        $meta=['source'=>at($file,$cls),'parent'=>$parent,'implements'=>$implements,'kind'=>$cls->getType(),'methods'=>[],'cli'=>null];
        $form=str_ends_with($parent??'','\FormRequest');
        $provider=str_ends_with($file,'ServiceProvider.php');
        $detailed=$form || $provider || str_contains($file,'/Controllers/') || str_contains($file,'/Jobs/') || preg_match('/\/Commands?\/|\/Console\/|\/Dto\/|CalculationInput\.php$|DomainEffectCommand\.php$/i',$file);
        $props=[]; $consts=[];
        foreach ($cls->getProperties() as $prop) foreach ($prop->props as $p) {
            $key=$p->name->toString();
            $props['this.'.$key]=typeNames($prop->type);
            if ($key==='signature' || $key==='name') {
                $cli=cliSpec(val($p->default),$p->getStartLine());
                if ($cli!==null && ($meta['cli']===null || $key==='signature')) $meta['cli']=$cli;
            }
        }
        foreach (($cls->getMethod('__construct')?->params ?? []) as $p) {
            if ($p->flags && $p->var instanceof E\Variable && is_string($p->var->name)) $props['this.'.$p->var->name]=typeNames($p->type);
        }
        foreach ($cls->getConstants() as $const) foreach ($const->consts as $cc) $consts[$cc->name->toString()]=val($cc->value,$consts);
        foreach ($cls->getMethods() as $m) {
            $method=$m->name->toString();
            $meta['methods'][$method]=true?methodData($m,$c,$file,$props,$form,$finder):['source'=>at($file,$m),'visibility'=>$m->isPublic()?'public':($m->isProtected()?'protected':'private')];
            if (!$provider) continue;
            foreach ($finder->findInstanceOf($m->stmts??[],E\MethodCall::class) as $n) {
                $name=ident($n->name);
                if ($name==='commands' && $n->var instanceof E\Variable && $n->var->name==='this') {
                    foreach (val(arg($n),$consts)??[] as $v) $out['command_registrations'][]=['class'=>$v,'kind'=>'provider_explicit','provider'=>$c,'source'=>at($file,$n)];
                }
                if ($n->var instanceof E\PropertyFetch && ident($n->var->name)==='app' && in_array($name,['bind','bindIf','singleton','singletonIf','scoped','instance','alias','tag','extend','when'],true)) {
                    $key=val(arg($n));
                    if (!is_string($key) && !is_array($key)) continue;
                    $node=arg($n,1); $concretes=[];
                    if ($node instanceof E\ArrowFunction && $node->expr instanceof E\New_) $concretes[] = ident($node->expr->class);
                    if ($node instanceof E\Closure) foreach ($finder->findInstanceOf($node->stmts,S\Return_::class) as $r) if ($r->expr instanceof E\New_) $concretes[]=ident($r->expr->class);
                    if (is_string(val($node))) $concretes[]=val($node);
                    $out['provider_bindings'][]=['source'=>at($file,$n),'provider'=>$c,'provider_method'=>$method,'kind'=>$name,'abstract'=>$key,'concrete_candidates'=>array_values(array_unique(array_filter($concretes))),'second_arg_kind'=>$node?->getType()];
                }
                if (in_array($name,['register','add','listen','subscribe','registerHandler'],true)) {
                    $arg=arg($n);
                    $out['special_registrations'][]=['source'=>at($file,$n),'provider'=>$c,'kind'=>$name,'first_class'=>$arg instanceof E\New_?ident($arg->class):($arg instanceof E\ClassConstFetch?val($arg):null)];
                }
            }
        }
        if ($props) $meta['typed_properties']=$props;
        $meta['methods']=(object)$meta['methods'];
        $out['classes'][$c]=$meta;
    }
}
echo json_encode($out,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR);
