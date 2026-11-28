<?php

declare(strict_types=1);

namespace App\Modules\Platform\Imports\Support;

use ZipArchive;

/**
 * Minimal, deterministic XLSX writer for backend-owned templates. It emits
 * four sheets: 填写数据, 填写说明, 可选字典 and 模板信息. The workbook contains
 * no macros, formulas, external links or remote resources.
 */
final class ImportTemplateWriter
{
    public function xlsx(ImportTemplateDefinition $template): string
    {
        $path = tempnam(sys_get_temp_dir(), 'v25-template-');

        if ($path === false) {
            throw new \RuntimeException('Unable to create a template file.');
        }

        $zip = new ZipArchive;
        if ($zip->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            @unlink($path);
            throw new \RuntimeException('Unable to create the XLSX template.');
        }

        try {
            $this->add($zip, '[Content_Types].xml', $this->contentTypes());
            $this->add($zip, '_rels/.rels', $this->rootRelationships());
            $this->add($zip, 'docProps/core.xml', $this->coreProperties($template));
            $this->add($zip, 'xl/workbook.xml', $this->workbook());
            $this->add($zip, 'xl/_rels/workbook.xml.rels', $this->workbookRelationships());
            $this->add($zip, 'xl/styles.xml', $this->styles());
            $this->add($zip, 'xl/sharedStrings.xml', $this->sharedStrings($this->allStrings($template)));
            $this->add($zip, 'xl/worksheets/sheet1.xml', $this->sheet($this->dataRows($template)));
            $this->add($zip, 'xl/worksheets/sheet2.xml', $this->sheet($this->instructionRows($template)));
            $this->add($zip, 'xl/worksheets/sheet3.xml', $this->sheet($this->dictionaryRows($template)));
            $this->add($zip, 'xl/worksheets/sheet4.xml', $this->sheet($this->metaRows($template)));
        } finally {
            $zip->close();
        }

        try {
            $contents = file_get_contents($path);
            if (! is_string($contents)) {
                throw new \RuntimeException('Unable to read the generated template.');
            }

            return $contents;
        } finally {
            @unlink($path);
        }
    }

    public function csv(ImportTemplateDefinition $template): string
    {
        $stream = fopen('php://temp', 'r+');
        if ($stream === false) {
            throw new \RuntimeException('Unable to create the CSV template.');
        }

        fwrite($stream, "\xEF\xBB\xBF");
        fputcsv($stream, $template->headers(), ',', '"', '');
        foreach ($this->instructionRows($template) as $row) {
            fputcsv($stream, $row, ',', '"', '');
        }

        rewind($stream);
        $contents = stream_get_contents($stream);
        fclose($stream);

        return is_string($contents) ? $contents : "\xEF\xBB\xBF";
    }

    /**
     * @return list<list<string>>
     */
    private function dataRows(ImportTemplateDefinition $template): array
    {
        return [$template->headers()];
    }

    /**
     * @return list<list<string>>
     */
    private function instructionRows(ImportTemplateDefinition $template): array
    {
        return [
            ['字段', '中文表头', '必填', '类型', '说明', '可选字典'],
            ...array_map(static fn (array $column): array => [
                (string) $column['key'],
                (string) $column['header'],
                $column['required'] ? '是' : '否',
                (string) $column['type'],
                (string) $column['description'],
                implode(' / ', (array) ($column['dictionary'] ?? [])),
            ], $template->columns),
        ];
    }

    /**
     * @return list<list<string>>
     */
    private function dictionaryRows(ImportTemplateDefinition $template): array
    {
        $rows = [['字段', '可选值']];

        foreach ($template->columns as $column) {
            $dictionary = (array) ($column['dictionary'] ?? []);
            if ($dictionary !== []) {
                $rows[] = [(string) $column['header'], implode(' | ', $dictionary)];
            }
        }

        return $rows;
    }

    /**
     * @return list<list<string>>
     */
    private function metaRows(ImportTemplateDefinition $template): array
    {
        return [
            ['模板类型', $template->type],
            ['模板名称', $template->label],
            ['模式', 'create'],
            ['Schema 版本', $template->schemaVersion],
            ['文件上限', '10 MB / 10,000 行 / 100 列'],
            ['安全说明', '禁止宏、外部链接、公式、重复表头或未知表头。'],
        ];
    }

    /**
     * @return list<string>
     */
    private function allStrings(ImportTemplateDefinition $template): array
    {
        return array_values(array_unique([
            ...$template->headers(),
            ...array_merge(...array_map(static fn (array $row): array => array_map('strval', $row), [
                ...$this->instructionRows($template),
                ...$this->dictionaryRows($template),
                ...$this->metaRows($template),
            ])),
        ]));
    }

    /**
     * @param  list<string>  $strings
     */
    private function sharedStrings(array $strings): string
    {
        $items = '';
        foreach ($strings as $string) {
            $items .= '<si><t xml:space="preserve">'.$this->escape($string).'</t></si>';
        }

        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="'.count($strings).'" uniqueCount="'.count($strings).'">'.$items.'</sst>';
    }

    /**
     * @param  list<list<string>>  $rows
     */
    private function sheet(array $rows): string
    {
        $xmlRows = '';
        foreach ($rows as $rowIndex => $row) {
            $cells = '';
            foreach ($row as $columnIndex => $value) {
                $reference = $this->columnName($columnIndex).($rowIndex + 1);
                $cells .= '<c r="'.$reference.'" t="inlineStr"><is><t xml:space="preserve">'.$this->escape((string) $value).'</t></is></c>';
            }
            $xmlRows .= '<row r="'.($rowIndex + 1).'">'.$cells.'</row>';
        }

        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'.$xmlRows.'</sheetData></worksheet>';
    }

    private function columnName(int $index): string
    {
        $name = '';
        $index++;
        while ($index > 0) {
            $remainder = ($index - 1) % 26;
            $name = chr(65 + $remainder).$name;
            $index = intdiv($index - 1, 26);
        }

        return $name;
    }

    private function escape(string $value): string
    {
        return htmlspecialchars($value, ENT_XML1 | ENT_QUOTES, 'UTF-8');
    }

    private function add(ZipArchive $zip, string $name, string $contents): void
    {
        if (! $zip->addFromString($name, $contents)) {
            throw new \RuntimeException('Unable to write template part '.$name.'.');
        }
    }

    private function contentTypes(): string
    {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            .'<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            .'<Default Extension="xml" ContentType="application/xml"/>'
            .'<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            .'<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            .'<Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            .'<Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            .'<Override PartName="/xl/worksheets/sheet4.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            .'<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>'
            .'<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
            .'<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
            .'</Types>';
    }

    private function rootRelationships(): string
    {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            .'<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            .'<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'
            .'</Relationships>';
    }

    private function workbook(): string
    {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            .'<sheets>'
            .'<sheet name="填写数据" sheetId="1" r:id="rId1"/>'
            .'<sheet name="填写说明" sheetId="2" r:id="rId2"/>'
            .'<sheet name="可选字典" sheetId="3" r:id="rId3"/>'
            .'<sheet name="模板信息" sheetId="4" r:id="rId4"/>'
            .'</sheets></workbook>';
    }

    private function workbookRelationships(): string
    {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            .'<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
            .'<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>'
            .'<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/>'
            .'<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet4.xml"/>'
            .'<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>'
            .'<Relationship Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
            .'</Relationships>';
    }

    private function styles(): string
    {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            .'<fonts count="1"><font><sz val="11"/><name val="Arial"/></font></fonts>'
            .'<fills count="1"><fill><patternFill patternType="none"/></fill></fills>'
            .'<borders count="1"><border/></borders>'
            .'<cellStyleXfs count="1"><xf/></cellStyleXfs>'
            .'<cellXfs count="1"><xf/></cellXfs>'
            .'</styleSheet>';
    }

    private function coreProperties(ImportTemplateDefinition $template): string
    {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/">'
            .'<dc:title>'.$this->escape($template->label).'</dc:title>'
            .'<dc:creator>FactoryHR</dc:creator>'
            .'</cp:coreProperties>';
    }
}
