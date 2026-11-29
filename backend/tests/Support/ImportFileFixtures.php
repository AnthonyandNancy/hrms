<?php

declare(strict_types=1);

namespace Tests\Support;

/**
 * Synthetic import files shared by the Platform import tests. The fixture
 * bytes are part of the accepted-import contract: existing assertions expect
 * these exact headers and row values.
 */
final class ImportFileFixtures
{
    /**
     * @param  list<array{0:string,1:string,2:string,3:string,4:string,5:string}>  $rows
     */
    public static function employeeCsv(array $rows): string
    {
        $csv = self::csvLine(['员工编号', '姓名', '部门编码', '入职日期', '雇佣类型', '基本工资(分)', '币种'])."\n";

        foreach ($rows as $row) {
            $csv .= self::csvLine([
                (string) $row[0],
                (string) $row[1],
                (string) $row[2],
                (string) $row[3],
                (string) $row[4],
                (string) $row[5],
                $row[5] === '' ? ' ' : 'CNY',
            ])."\n";
        }

        return $csv;
    }

    /** @param list<array<int, string>> $rows */
    public static function employeeCsvWithPosition(array $rows): string
    {
        $csv = self::csvLine(['员工编号', '姓名', '部门编码', '岗位编码', '入职日期', '雇佣类型', '基本工资(分)', '币种'])."\n";

        foreach ($rows as $row) {
            $csv .= self::csvLine([...$row, 'CNY'])."\n";
        }

        return $csv;
    }

    /** @param list<string> $fields */
    private static function csvLine(array $fields): string
    {
        return implode(',', array_map(
            static fn (string $value): string => '"'.str_replace('"', '""', $value).'"',
            $fields,
        ));
    }
}
