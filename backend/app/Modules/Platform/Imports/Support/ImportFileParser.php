<?php

declare(strict_types=1);

namespace App\Modules\Platform\Imports\Support;

use App\Shared\Exceptions\ValidationException;
use SimpleXMLElement;
use ZipArchive;

/**
 * Security-bounded CSV/XLSX reader. Parsing never writes business data and
 * rejects macros, external links, formulas, duplicate/blank headers, path
 * traversal and unbounded archive expansion.
 */
final class ImportFileParser
{
    public const MAX_FILE_BYTES = 10 * 1024 * 1024;

    public const MAX_ROWS = 10000;

    public const MAX_COLUMNS = 100;

    private const MAX_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;

    /**
     * @return array{headers:list<string>, rows:list<array{source_row:int, values:array<string, string>}>}
     */
    public function parse(string $contents, string $format): array
    {
        if (strlen($contents) > self::MAX_FILE_BYTES) {
            throw new ValidationException(['file' => ['导入文件不能超过 10 MB。']]);
        }

        return match (strtolower($format)) {
            'csv' => $this->parseCsv($contents),
            'xlsx' => $this->parseXlsx($contents),
            default => throw new ValidationException(['file' => ['仅支持 .xlsx 或 UTF-8 CSV 文件。']]),
        };
    }

    /**
     * @return array{headers:list<string>, rows:list<array{source_row:int, values:array<string, string>}>}
     */
    private function parseCsv(string $contents): array
    {
        if (str_starts_with($contents, "\xEF\xBB\xBF")) {
            $contents = substr($contents, 3);
        }

        $stream = fopen('php://temp', 'r+');

        if ($stream === false) {
            throw new ValidationException(['file' => ['无法读取导入文件。']]);
        }

        fwrite($stream, $contents);
        rewind($stream);

        try {
            $rawHeader = fgetcsv($stream, 0, ',', '"', '');
            if ($rawHeader === false || $rawHeader === [null]) {
                throw new ValidationException(['file' => ['导入文件缺少表头。']]);
            }

            $headers = $this->cleanHeaders(array_map(static fn (mixed $value): string => (string) $value, $rawHeader));
            $rows = [];
            $sourceRow = 1;

            while (($values = fgetcsv($stream, 0, ',', '"', '')) !== false) {
                $sourceRow++;

                if ($sourceRow > self::MAX_ROWS + 1) {
                    throw new ValidationException(['file' => ['导入文件最多包含 10,000 行数据。']]);
                }

                if ($values === [null]) {
                    continue;
                }

                if (count($values) > self::MAX_COLUMNS) {
                    throw new ValidationException(['file' => ['导入文件最多包含 100 列。']]);
                }

                $values = array_pad(array_slice($values, 0, count($headers)), count($headers), '');
                $mapped = [];

                foreach ($headers as $index => $header) {
                    $value = $values[$index] ?? '';
                    $mapped[$header] = is_string($value) ? trim($value) : (string) $value;
                }

                if (array_filter($mapped, static fn (string $value): bool => $value !== '') === []) {
                    continue;
                }

                $rows[] = ['source_row' => $sourceRow, 'values' => $mapped];
            }

            return ['headers' => $headers, 'rows' => $rows];
        } finally {
            fclose($stream);
        }
    }

    /**
     * @return array{headers:list<string>, rows:list<array{source_row:int, values:array<string, string>}>}
     */
    private function parseXlsx(string $contents): array
    {
        $path = tempnam(sys_get_temp_dir(), 'v25-import-');

        if ($path === false) {
            throw new ValidationException(['file' => ['无法读取导入文件。']]);
        }

        file_put_contents($path, $contents);
        $zip = new ZipArchive;

        try {
            if ($zip->open($path, ZipArchive::RDONLY) !== true) {
                throw new ValidationException(['file' => ['XLSX 文件损坏或格式不正确。']]);
            }

            $this->assertSafeArchive($zip);
            $firstSheet = $this->firstWorksheetPath($zip);
            $sharedStrings = $this->sharedStrings($zip);
            $xml = $zip->getFromName($firstSheet);

            if (! is_string($xml)) {
                throw new ValidationException(['file' => ['XLSX 文件缺少工作表。']]);
            }

            $sheet = simplexml_load_string($xml, SimpleXMLElement::class, LIBXML_NONET | LIBXML_NOERROR);

            if (! $sheet instanceof SimpleXMLElement) {
                throw new ValidationException(['file' => ['XLSX 工作表无法解析。']]);
            }

            $rows = $this->xlsxRows($sheet, $sharedStrings);
            if ($rows === []) {
                throw new ValidationException(['file' => ['导入文件缺少表头。']]);
            }

            $headers = $this->cleanHeaders($rows[0]);
            $data = [];

            foreach (array_slice($rows, 1) as $offset => $row) {
                $sourceRow = $offset + 2;
                if (count($data) >= self::MAX_ROWS) {
                    throw new ValidationException(['file' => ['导入文件最多包含 10,000 行数据。']]);
                }

                $mapped = [];
                foreach ($headers as $index => $header) {
                    $mapped[$header] = trim((string) ($row[$index] ?? ''));
                }

                if (array_filter($mapped, static fn (string $value): bool => $value !== '') === []) {
                    continue;
                }

                $data[] = ['source_row' => $sourceRow, 'values' => $mapped];
            }

            return ['headers' => $headers, 'rows' => $data];
        } finally {
            $zip->close();
            @unlink($path);
        }
    }

    private function assertSafeArchive(ZipArchive $zip): void
    {
        $uncompressed = 0;

        for ($index = 0; $index < $zip->numFiles; $index++) {
            $name = (string) $zip->getNameIndex($index);
            $stat = $zip->statIndex($index);

            if ($stat === false) {
                throw new ValidationException(['file' => ['XLSX 归档无法读取。']]);
            }

            $normalized = str_replace('\\', '/', $name);
            if (str_contains($normalized, '../') || str_starts_with($normalized, '/')) {
                throw new ValidationException(['file' => ['XLSX 归档包含不安全路径。']]);
            }

            if (str_starts_with($normalized, 'xl/externalLinks/')
                || str_contains($normalized, 'vbaProject')
                || str_contains($normalized, 'macrosheet')
                || str_contains($normalized, 'connections.xml')) {
                throw new ValidationException(['file' => ['导入模板不得包含宏、外部链接或数据连接。']]);
            }

            $uncompressed += (int) ($stat['size'] ?? 0);
            if ($uncompressed > self::MAX_UNCOMPRESSED_BYTES) {
                throw new ValidationException(['file' => ['XLSX 解压后体积超过安全上限。']]);
            }
        }
    }

    private function firstWorksheetPath(ZipArchive $zip): string
    {
        $workbook = $zip->getFromName('xl/workbook.xml');
        $rels = $zip->getFromName('xl/_rels/workbook.xml.rels');

        if (! is_string($workbook) || ! is_string($rels)) {
            throw new ValidationException(['file' => ['XLSX 文件缺少工作簿关系。']]);
        }

        $workbookXml = simplexml_load_string($workbook, SimpleXMLElement::class, LIBXML_NONET | LIBXML_NOERROR);
        $relsXml = simplexml_load_string($rels, SimpleXMLElement::class, LIBXML_NONET | LIBXML_NOERROR);

        if (! $workbookXml instanceof SimpleXMLElement || ! $relsXml instanceof SimpleXMLElement) {
            throw new ValidationException(['file' => ['XLSX 工作簿无法解析。']]);
        }

        $workbookXml->registerXPathNamespace('m', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main');
        $workbookXml->registerXPathNamespace('r', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships');
        $relsXml->registerXPathNamespace('r', 'http://schemas.openxmlformats.org/package/2006/relationships');

        $sheetNodes = $workbookXml->xpath('//m:sheets/m:sheet');
        $sheet = is_array($sheetNodes) ? ($sheetNodes[0] ?? null) : null;
        $relationshipId = $sheet instanceof SimpleXMLElement
            ? (string) ($sheet->attributes('http://schemas.openxmlformats.org/officeDocument/2006/relationships')['id'] ?? '')
            : '';

        foreach ($relsXml->xpath('//r:Relationship') ?: [] as $relationship) {
            if ((string) ($relationship['Id'] ?? '') !== $relationshipId) {
                continue;
            }

            $target = (string) ($relationship['Target'] ?? '');
            $target = ltrim(str_replace('\\', '/', $target), '/');
            $path = str_starts_with($target, 'xl/') ? $target : 'xl/'.$target;

            if ($zip->locateName($path) !== false) {
                return $path;
            }
        }

        if ($zip->locateName('xl/worksheets/sheet1.xml') !== false) {
            return 'xl/worksheets/sheet1.xml';
        }

        throw new ValidationException(['file' => ['XLSX 文件缺少工作表。']]);
    }

    /**
     * @return list<string>
     */
    private function sharedStrings(ZipArchive $zip): array
    {
        $xml = $zip->getFromName('xl/sharedStrings.xml');
        if (! is_string($xml)) {
            return [];
        }

        $shared = simplexml_load_string($xml, SimpleXMLElement::class, LIBXML_NONET | LIBXML_NOERROR);
        if (! $shared instanceof SimpleXMLElement) {
            throw new ValidationException(['file' => ['XLSX 共享字符串无法解析。']]);
        }

        $shared->registerXPathNamespace('m', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main');
        $strings = [];

        foreach ($shared->xpath('//m:si') ?: [] as $item) {
            $item->registerXPathNamespace('m', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main');
            $texts = $item->xpath('.//m:t') ?: [];
            $value = '';
            foreach ($texts as $text) {
                $value .= (string) $text;
            }
            $strings[] = $value;
        }

        return $strings;
    }

    /**
     * @param  list<string>  $sharedStrings
     * @return list<list<string>>
     */
    private function xlsxRows(SimpleXMLElement $sheet, array $sharedStrings): array
    {
        $sheet->registerXPathNamespace('m', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main');
        $rows = [];
        $maxColumns = 0;

        foreach ($sheet->xpath('//m:sheetData/m:row') ?: [] as $row) {
            $row->registerXPathNamespace('m', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main');

            if (($row->xpath('.//m:f') ?: []) !== []) {
                throw new ValidationException(['file' => ['导入模板不得包含公式。']]);
            }

            $indexed = [];

            foreach ($row->xpath('m:c') ?: [] as $cell) {
                $cell->registerXPathNamespace('m', 'http://schemas.openxmlformats.org/spreadsheetml/2006/main');
                $reference = (string) ($cell['r'] ?? '');
                $column = $this->columnIndex($reference);
                if ($column >= self::MAX_COLUMNS) {
                    throw new ValidationException(['file' => ['导入文件最多包含 100 列。']]);
                }
                $maxColumns = max($maxColumns, $column + 1);

                $type = (string) ($cell['t'] ?? '');
                $value = match ($type) {
                    'inlineStr' => (string) (($cell->xpath('.//m:is/m:t') ?: [''])[0] ?? ''),
                    's' => $sharedStrings[(int) (($cell->xpath('.//m:v') ?: [-1])[0] ?? -1)] ?? '',
                    default => (string) (($cell->xpath('.//m:v') ?: [''])[0] ?? ''),
                };
                $indexed[$column] = $value;
            }

            if ($maxColumns > self::MAX_COLUMNS) {
                throw new ValidationException(['file' => ['导入文件最多包含 100 列。']]);
            }

            $width = $indexed === [] ? 0 : max(array_keys($indexed)) + 1;
            $values = [];
            for ($column = 0; $column < $width; $column++) {
                $values[] = (string) ($indexed[$column] ?? '');
            }

            if (array_filter($values, static fn (string $value): bool => trim($value) !== '') !== []) {
                $rows[] = $values;
            }
        }

        if (count($rows) > self::MAX_ROWS + 1) {
            throw new ValidationException(['file' => ['导入文件最多包含 10,000 行数据。']]);
        }

        return $rows;
    }

    private function columnIndex(string $reference): int
    {
        $letters = strtoupper((string) preg_replace('/[^A-Za-z]/', '', $reference));
        if ($letters === '') {
            throw new ValidationException(['file' => ['XLSX 单元格引用无效。']]);
        }

        $index = 0;
        foreach (str_split($letters) as $letter) {
            $index = ($index * 26) + (ord($letter) - 64);
        }

        return $index - 1;
    }

    /**
     * @param  list<string>  $raw
     * @return list<string>
     */
    private function cleanHeaders(array $raw): array
    {
        $headers = [];

        foreach ($raw as $index => $header) {
            $normalized = trim($header);
            if ($normalized === '') {
                continue;
            }

            if (in_array($normalized, $headers, true)) {
                throw new ValidationException(['file' => ['导入文件包含重复表头：'.$normalized.'。']]);
            }

            if (count($headers) >= self::MAX_COLUMNS) {
                throw new ValidationException(['file' => ['导入文件最多包含 100 列。']]);
            }

            $headers[] = $normalized;
        }

        if ($headers === []) {
            throw new ValidationException(['file' => ['导入文件缺少表头。']]);
        }

        return $headers;
    }
}
