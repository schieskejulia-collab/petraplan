"""The old text entry uses the existing delimited reader, never a second parser."""
from .load_csv import load_csv

def load_text(data: bytes, delimiter='\t'):
    return load_csv(data, delimiter)
