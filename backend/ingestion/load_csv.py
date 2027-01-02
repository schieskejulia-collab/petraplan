"""The existing CSV entry, now a loss-aware, read-only observation adapter."""
import csv
import io
from .tabular_contract import MAX_BYTES, MAX_COLUMNS, observation, sheet_observations

def load_csv(data: bytes, delimiter=','):
    if not isinstance(data, bytes) or not 1 <= len(data) <= MAX_BYTES:
        raise ValueError('CSV requires 1 byte to 1 MiB')
    if delimiter not in (',', ';', '\t'):
        raise ValueError('Explicit comma, semicolon or tab delimiter required')
    text = data.decode('utf-8-sig', errors='strict')
    if '\0' in text:
        raise ValueError('NUL is not a supported CSV character')
    def rows():
        reader = csv.reader(io.StringIO(text, newline=''), delimiter=delimiter, strict=True)
        try:
            for row in reader:
                if len(row) > MAX_COLUMNS:
                    raise ValueError('Table column limit exceeded')
                # No header promotion, type conversion, NA detection or formula evaluation.
                yield [observation(value, i) for i, value in enumerate(row, 1)]
        except csv.Error as error:
            raise ValueError('Malformed delimited text') from error
    return [sheet_observations('Table', rows())]
