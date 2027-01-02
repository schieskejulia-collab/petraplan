"""Bounded local observations; no schema inference or release authority."""
from datetime import date, datetime, time, timedelta
import math
import json

MAX_BYTES = 1024 * 1024
MAX_ROWS = 2000
MAX_COLUMNS = 128
MAX_CELLS = 50000
MAX_CELL_TEXT = 32768
MAX_SHEETS = 16
PREVIEW_ROWS = 20
MAX_PREVIEW_JSON_PER_SHEET = 64 * 1024

def observation(value, column, kind=None, number_format=None):
    if isinstance(value, str):
        if len(value) > MAX_CELL_TEXT or '\0' in value:
            raise ValueError('Cell text exceeds the observation contract')
        kind = kind or 'text'
    elif value is None:
        kind = 'empty'
    elif isinstance(value, bool):
        kind = 'boolean'
    elif isinstance(value, (int, float)):
        if isinstance(value, float) and not math.isfinite(value):
            raise ValueError('Non-finite cell value')
        # Numeric workbook parser results are not source lexical/display values.
        value = str(value)
        kind = 'parsed_number'
    elif isinstance(value, (datetime, date, time)):
        value, kind = value.isoformat(), 'parsed_datetime'
    elif isinstance(value, timedelta):
        value, kind = str(value), 'parsed_duration'
    else:
        raise ValueError('Unsupported workbook cell representation')
    cell = {'column': column, 'kind': kind, 'observedValue': value}
    if number_format is not None:
        if not isinstance(number_format, str) or len(number_format) > MAX_CELL_TEXT:
            raise ValueError('Unsupported number format')
        cell['numberFormat'] = number_format
    return cell

def sheet_observations(name, rows, counted_cells=0):
    """Observe row positions, including duplicate/empty headers and blank rows.
    Preview is bounded independently of complete row/cell counts."""
    preview, widths = [], set()
    rows_seen = cells_seen = max_columns = preview_bytes = 0
    budget_reached = False
    for row_index, row in enumerate(rows, 1):
        if row_index > MAX_ROWS or len(row) > MAX_COLUMNS:
            raise ValueError('Table row/column limit exceeded')
        cells_seen += len(row)
        if counted_cells + cells_seen > MAX_CELLS:
            raise ValueError('Table cell limit exceeded')
        rows_seen = row_index
        max_columns = max(max_columns, len(row))
        widths.add(len(row))
        if row_index <= PREVIEW_ROWS and not budget_reached:
            # Bound serialized output even for repeated large workbook styles.
            # Count cells incrementally; never materialize an oversized row as JSON.
            row_bytes = 64
            for cell in row:
                row_bytes += len(json.dumps(cell, ensure_ascii=True, separators=(',', ':'))) + 1
                if preview_bytes + row_bytes > MAX_PREVIEW_JSON_PER_SHEET:
                    budget_reached = True
                    break
            if not budget_reached:
                preview.append({'row': row_index, 'cells': row})
                preview_bytes += row_bytes
    return {'name': name, 'rowCount': rows_seen, 'columnCount': max_columns,
            'cellCount': cells_seen, 'preview': preview,
            'previewTruncated': rows_seen > len(preview), 'previewBudgetReached': budget_reached,
            'varyingRowWidths': len(widths) > 1}
