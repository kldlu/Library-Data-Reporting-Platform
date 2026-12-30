// Produce a single-sheet Excel workbook offline. User-entered text is always a text cell.
const finalWorkbookType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const xlsxMain = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const xlsxOfficeRel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const xlsxPackageRel = 'http://schemas.openxmlformats.org/package/2006/relationships';
const xlsxXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

function xlsxText(value) {
  return String(value)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\uFFFE\uFFFF]/g, '')
    .replace(/_x[0-9a-f]{4}_/gi, code => '_x005F_' + code.slice(1))
    .replace(/[&<>]/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;'}[char]))
    .replace(/\r/g, '&#13;');
}

function finalNumericValue(value) {
  if (value == null || String(value).trim() === '') return null;
  const text = String(value).trim();
  // Convert numeric inputs while keeping any legacy non-numeric entry as text.
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return value;
  const number = Number(text);
  return Number.isFinite(number) ? number : value;
}

function excelColumn(index) {
  let letters = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    letters = String.fromCharCode(65 + ((n - 1) % 26)) + letters;
  }
  return letters;
}

function makeFinalWorkbook(rows) {
  if (rows.length > 1048576) throw new Error('超过 Excel 单个工作表的行数上限。');
  const columnCount = rows[0].length;
  if (columnCount > 16384) throw new Error('超过 Excel 单个工作表的列数上限。');
  const rowXml = rows.map((row, index) => {
    const rowNumber = index + 1;
    const cells = row.map((value, column) => {
      const ref = excelColumn(column) + rowNumber;
      if (value == null || value === '') return '';
      if (String(value).length > 32767) throw new Error('单元格 ' + ref + ' 的内容超过 Excel 字数上限。');
      if (typeof value === 'number' && Number.isFinite(value)) return '<c r="' + ref + '"><v>' + value + '</v></c>';
      return '<c r="' + ref + '"' + (index === 0 ? ' s="1"' : '') +
        ' t="inlineStr"><is><t xml:space="preserve">' + xlsxText(value) + '</t></is></c>';
    });
    return '<row r="' + rowNumber + '">' + cells.join('') + '</row>';
  }).join('');
  const defaultWidths = [34, 24, 15, 30, 37, 50, 16];
  const widths = rows[0].map((label, index) => defaultWidths[index] || Math.min(42, Math.max(20, label.length * 2 + 5)));
  const columns = widths.map((width, i) =>
    '<col min="' + (i+1) + '" max="' + (i+1) + '" width="' + width + '" customWidth="1"/>').join('');
  const end = excelColumn(columnCount - 1) + rows.length;
  const types = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
  return xlsxStoreZip({
    '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="' + types + 'sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="' + types + 'worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="' + types + 'styles+xml"/></Types>',
    '_rels/.rels': '<Relationships xmlns="' + xlsxPackageRel + '"><Relationship Id="rId1" Type="' +
      xlsxOfficeRel + '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': '<workbook xmlns="' + xlsxMain + '" xmlns:r="' + xlsxOfficeRel +
      '"><bookViews><workbookView/></bookViews><sheets><sheet name="正式数据" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships xmlns="' + xlsxPackageRel + '">' +
      '<Relationship Id="rId1" Type="' + xlsxOfficeRel + '/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="' + xlsxOfficeRel + '/styles" Target="styles.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': '<worksheet xmlns="' + xlsxMain + '"><dimension ref="A1:' + end +
      '"/><sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
      '<selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>' +
      '<sheetFormatPr defaultRowHeight="16"/><cols>' + columns + '</cols><sheetData>' + rowXml +
      '</sheetData><autoFilter ref="A1:' + end + '"/></worksheet>',
    'xl/styles.xml': '<styleSheet xmlns="' + xlsxMain + '">' +
      '<fonts count="2"><font><sz val="11"/><name val="Microsoft YaHei"/></font>' +
      '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Microsoft YaHei"/></font></fonts>' +
      '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FF184266"/><bgColor indexed="64"/></patternFill></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1">' +
      '<alignment horizontal="center" vertical="center"/></xf></cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
  });
}

function xlsxCrc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function xlsxStoreZip(parts) {
  const encoder = new TextEncoder();
  const entries = Object.entries(parts);
  const blocks = [], directory = [];
  let offset = 0, directorySize = 0;
  const header = length => new DataView(new ArrayBuffer(length));
  // ZIP method 0 stores each XML entry uncompressed. File paths are ASCII.
  for (const [name, xml] of entries) {
    const nameBytes = encoder.encode(name);
    const body = encoder.encode(xlsxXml + xml);
    const crc = xlsxCrc32(body);
    const local = header(30);
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(12, 33, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, body.length, true);
    local.setUint32(22, body.length, true);
    local.setUint16(26, nameBytes.length, true);
    const central = header(46);
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    central.setUint16(6, 20, true);
    central.setUint16(14, 33, true);
    central.setUint32(16, crc, true);
    central.setUint32(20, body.length, true);
    central.setUint32(24, body.length, true);
    central.setUint16(28, nameBytes.length, true);
    central.setUint32(42, offset, true);
    blocks.push(local.buffer, nameBytes, body);
    directory.push(central.buffer, nameBytes);
    offset += 30 + nameBytes.length + body.length;
    directorySize += 46 + nameBytes.length;
  }
  const end = header(22);
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob([...blocks, ...directory, end.buffer], {type: finalWorkbookType});
}
