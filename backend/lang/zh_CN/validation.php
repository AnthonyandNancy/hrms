<?php

declare(strict_types=1);

/*
|--------------------------------------------------------------------------
| Simplified Chinese validation messages
|--------------------------------------------------------------------------
|
| The key set mirrors the framework's en/validation.php. Any rule that is
| missing here falls back to the framework English file through
| config('app.fallback_locale'), so a gap degrades to readable English
| rather than an untranslated key.
|
*/

return [

    'accepted' => '必须接受 :attribute 字段。',
    'active_url' => ':attribute 必须是一个有效的 URL。',
    'after' => ':attribute 必须是一个在 :date 之后的日期。',
    'after_or_equal' => ':attribute 必须是一个在 :date 之后或等于 :date 的日期。',
    'alpha' => ':attribute 只能包含字母。',
    'alpha_dash' => ':attribute 只能包含字母、数字、短横线和下划线。',
    'alpha_num' => ':attribute 只能包含字母和数字。',
    'array' => ':attribute 必须是一个数组。',
    'before' => ':attribute 必须是一个在 :date 之前的日期。',
    'before_or_equal' => ':attribute 必须是一个在 :date 之前或等于 :date 的日期。',
    'boolean' => ':attribute 必须为 true 或 false。',
    'confirmed' => ':attribute 两次输入不一致。',
    'date' => ':attribute 不是有效的日期。',
    'date_format' => ':attribute 必须符合格式 :format。',
    'different' => ':attribute 和 :other 必须不同。',
    'digits' => ':attribute 必须是 :digits 位数字。',
    'digits_between' => ':attribute 必须是 :min 到 :max 位数字。',
    'email' => ':attribute 必须是有效的邮箱地址。',
    'enum' => '所选的 :attribute 无效。',
    'exists' => '所选的 :attribute 无效。',
    'file' => ':attribute 必须是文件。',
    'filled' => ':attribute 字段必须有值。',
    'image' => ':attribute 必须是图片。',
    'in' => '所选的 :attribute 无效。',
    'integer' => ':attribute 必须是整数。',
    'json' => ':attribute 必须是有效的 JSON 字符串。',
    'max' => [
        'array' => ':attribute 最多只能有 :max 项。',
        'file' => ':attribute 不能大于 :max KB。',
        'numeric' => ':attribute 不能大于 :max。',
        'string' => ':attribute 最多只能有 :max 个字符。',
    ],
    'min' => [
        'array' => ':attribute 必须至少有 :min 项。',
        'file' => ':attribute 不能小于 :min KB。',
        'numeric' => ':attribute 不能小于 :min。',
        'string' => ':attribute 必须至少有 :min 个字符。',
    ],
    'numeric' => ':attribute 必须是数字。',
    'regex' => ':attribute 格式无效。',
    'required' => ':attribute 字段是必填项。',
    'required_if' => '当 :other 为 :value 时，:attribute 字段是必填项。',
    'required_with' => '当 :values 存在时，:attribute 字段是必填项。',
    'same' => ':attribute 和 :other 必须相同。',
    'string' => ':attribute 必须是字符串。',
    'unique' => ':attribute 已存在。',
    'uploaded' => ':attribute 上传失败。',
    'url' => ':attribute 必须是有效的 URL。',

    'attributes' => [
        'name' => '名称',
        'code' => '编码',
        'title' => '标题',
        'email' => '邮箱',
        'password' => '密码',
        'reason' => '原因',
        'comment' => '备注',
        'status' => '状态',
        'type' => '类型',
        'amount' => '金额',
        'capacity' => '容量',
        'headcount' => '招聘人数',
        'destination' => '目的地',
        'purpose' => '事由',
        'valid_from' => '生效日期',
        'valid_to' => '失效日期',
        'effective_from' => '生效日期',
        'effective_to' => '失效日期',
        'as_of' => '业务日期',
        'period' => '期间',
        'period_from' => '周期开始',
        'period_to' => '周期结束',
        'starts_on' => '开始日期',
        'ends_on' => '结束日期',
        'starts_at' => '开始时间',
        'ends_at' => '结束时间',
        'from_date' => '开始日期',
        'to_date' => '结束日期',
        'org_unit_id' => '组织部门',
        'employment_id' => '员工',
        'requisition_no' => '招聘编号',
        'program_id' => '培训项目',
        'leave_type_code' => '假期类型',
        'employee_no' => '员工编号',
        'opening_minutes' => '期初分钟数',
        'effective_on' => '生效日期',
        'purpose_code' => '用途',
        'fields' => '导出字段',
    ],
];
