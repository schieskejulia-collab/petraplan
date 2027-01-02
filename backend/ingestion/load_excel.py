"""Repair the original Excel entry: bounded .xlsx observations, no execution."""
from io import BytesIO
from pathlib import PurePosixPath
import re
from xml.etree import ElementTree as ET
from zipfile import ZipFile, BadZipFile, ZIP_STORED, ZIP_DEFLATED

from .tabular_contract import (
    MAX_BYTES, MAX_COLUMNS, MAX_ROWS, MAX_SHEETS, observation, sheet_observations,
)
MAX_ARCHIVE_BYTES = 8 * 1024 * 1024
MAX_PARTS = 256
CELL = re.compile(r'^([A-Z]{1,3})([1-9][0-9]{0,6})$')

def check_coordinate(value):
    match = CELL.fullmatch(value)
    if not match:
        raise ValueError('Invalid worksheet coordinate')
    col = 0
    for char in match.group(1):
        col = col * 26 + ord(char) - 64
    if col > MAX_COLUMNS or int(match.group(2)) > MAX_ROWS:
        raise ValueError('Worksheet coordinate exceeds local limits')
    return col, int(match.group(2))

def inspect_container(data):
    """Reject oversized/sparse/active archives BEFORE the standard XLSX reader."""
    with ZipFile(BytesIO(data)) as archive:
        infos = archive.infolist()
        names = {item.filename for item in infos}
        if len(infos) != len(names) or len(infos) > MAX_PARTS:
            raise ValueError('Duplicate or excessive workbook parts')
        if sum(item.file_size for item in infos) > MAX_ARCHIVE_BYTES:
            raise ValueError('Expanded workbook exceeds limit')
        if not {'[Content_Types].xml', 'xl/workbook.xml'}.issubset(names):
            raise ValueError('Not a supported .xlsx workbook')
        worksheet_count = 0
        for info in infos:
            name = info.filename
            p = PurePosixPath(name)
            lower = name.lower()
            if (p.is_absolute() or '..' in p.parts or '\\' in name or info.flag_bits & 1
                or info.compress_type not in (ZIP_STORED, ZIP_DEFLATED)):
                raise ValueError('Unsafe workbook archive member')
            if any(part in lower for part in ('vbaproject', '/externallinks/', '/embeddings/', '/activex/')):
                raise ValueError('Active or external workbook content is not supported')
            if info.is_dir():
                continue
            if lower.endswith(('.xml', '.rels')):
                raw = archive.read(info)
                text = raw.decode('utf-8-sig', errors='strict')
                if '\0' in text or '<!DOCTYPE' in text or '<!ENTITY' in text:
                    raise ValueError('Unsafe or unsupported workbook XML')
                root = ET.fromstring(text)
                if lower.endswith('.rels') and any(
                    e.attrib.get('TargetMode', '').lower() == 'external' for e in root.iter()
                ):
                    raise ValueError('External workbook relationships are not supported')
                if root.tag.endswith('}worksheet'):
                    worksheet_count += 1
                    seen_rows = set()
                    previous_row = 0
                    for row in root.iterfind('.//{*}row'):
                        r = row.get('r', '')
                        if not r.isascii() or not r.isdecimal() or len(r) > 4 or not 1 <= int(r) <= MAX_ROWS or str(int(r)) != r or int(r) <= previous_row:
                            raise ValueError('Invalid or excessive worksheet row')
                        seen_rows.add(r)
                        previous_row = int(r)
                        previous_col = 0
                        for cell in row.findall('{*}c'):
                            coord = cell.get('r', '')
                            col, row_num = check_coordinate(coord)
                            if row_num != previous_row or col <= previous_col:
                                raise ValueError('Inconsistent worksheet coordinate')
                            previous_col = col
                    if len(seen_rows) > MAX_ROWS:
                        raise ValueError('Worksheet row limit exceeded')
        if not 1 <= worksheet_count <= MAX_SHEETS:
            raise ValueError('Worksheet count exceeds local limits')

def load_excel(data: bytes):
    if not isinstance(data, bytes) or not 1 <= len(data) <= MAX_BYTES:
        raise ValueError('XLSX requires 1 byte to 1 MiB')
    try:
        inspect_container(data)
    except (BadZipFile, ET.ParseError, UnicodeError, RuntimeError) as error:
        raise ValueError('Malformed or unsupported .xlsx container') from error
    try:
        from openpyxl import load_workbook
    except ImportError as error:
        raise ValueError('The pinned local XLSX reader is not installed') from error
    workbook = None
    try:
        workbook = load_workbook(BytesIO(data), read_only=True, data_only=False, keep_links=False)
        if not 1 <= len(workbook.worksheets) <= MAX_SHEETS:
            raise ValueError('Worksheet count exceeds local limits')
        sheets, count = [], 0
        for sheet in workbook.worksheets:
            # Do not let an incorrect declared dimension hide actual cells.
            sheet.reset_dimensions()
            def rows():
                for raw_row in sheet.iter_rows():
                    yield [observation(cell.value, i,
                                       'formula_text' if cell.data_type == 'f' else
                                       'error_text' if cell.data_type == 'e' else None,
                                       getattr(cell, 'number_format', None))
                           for i, cell in enumerate(raw_row, 1)]
            result = sheet_observations(sheet.title, rows(), count)
            count += result['cellCount']
            sheets.append(result)
        return sheets
    except (ValueError, KeyError, TypeError, IndexError, AttributeError, OSError) as error:
        raise ValueError('Workbook cannot be observed under the bounded XLSX contract') from error
    finally:
        if workbook is not None:
            workbook.close()
