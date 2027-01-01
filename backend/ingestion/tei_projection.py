"""Read-only reference adapter for this Henoch TEI profile. Python 3, stdlib only.

This module implements the bounded Henoch profile; it does not authorize release.
Byte identity, extraction, numbering and semantic correctness are separate gates.
"""
from __future__ import annotations

import collections
import hashlib
import json
import xml.etree.ElementTree as ET
from xml.parsers import expat

TEI = 'http://www.tei-c.org/ns/1.0'
XML = 'http://www.w3.org/XML/1998/namespace'
NS = {'t': TEI}
Q = lambda s: '{' + TEI + '}' + s
X = lambda s: '{' + XML + '}' + s


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def normalized(text):
    """Display whitespace only; this is not a semantic normalization."""
    return ' '.join(text.split())


def byte_locations(raw):
    """Get exact element byte intervals from Expat, not regular expressions."""
    parser = expat.ParserCreate(namespace_separator='}')
    stack, spans = [], []

    def opening_tag_end(start_at):
        # Expat reports byte offsets; scan the opening tag without mistaking
        # a literal '>' in a quoted attribute for the end of the tag.
        quote = None
        for offset in range(start_at + 1, len(raw)):
            ch = raw[offset]
            if quote is not None:
                if ch == quote:
                    quote = None
            elif ch in (34, 39):
                quote = ch
            elif ch == 62:
                return offset + 1
        raise ValueError('Unterminated XML opening tag')

    def start(name, attrs):
        start_at = parser.CurrentByteIndex
        open_end = opening_tag_end(start_at)
        stack.append((name, start_at, open_end))

    def end(name):
        open_name, start_at, open_end = stack.pop()
        if open_name != name:
            raise ValueError('XML element location mismatch')
        if raw[open_end - 2:open_end] == b'/>':
            # The end event can point at the next tag (including the parent's
            # closing tag), so derive this interval from the opening tag itself.
            end_at = open_end
        else:
            end_at = parser.CurrentByteIndex
            if end_at < open_end or raw[end_at:end_at + 2] != b'</':
                raise ValueError('XML closing tag location mismatch')
            end_at = raw.index(b'>', end_at) + 1
        spans.append((name, start_at, end_at))

    parser.StartElementHandler, parser.EndElementHandler = start, end
    parser.ExternalEntityRefHandler = lambda *args: 0
    parser.Parse(raw, True)
    return sorted(spans, key=lambda x: x[1])


def inspect(raw, trusted_sha256):
    actual = sha256(raw)
    result = {'source_sha256': actual, 'byte_identity': 'MATCH' if actual == trusted_sha256 else 'MISMATCH',
              'errors': [], 'warnings': [], 'chapters': [], 'lines': [],
              'semantic_status': 'UNPROVEN', 'schema_validation': 'NOT_RUN',
              'historical_truth': 'UNPROVEN'}

    def err(code, location='', detail=''):
        result['errors'].append({'code': code, 'location': location, 'detail': detail})

    def warn(code, location='', detail=''):
        result['warnings'].append({'code': code, 'location': location, 'detail': detail})

    if b'<!DOCTYPE' in raw.upper() or b'<!ENTITY' in raw.upper():
        err('DTD_OR_ENTITY_FORBIDDEN')
        result['gate'] = 'BLOCKED'
        return result
    try:
        root = ET.fromstring(raw)
    except (ET.ParseError, UnicodeError, ValueError) as exc:
        err('XML_PARSE_ERROR', detail=str(exc))
        result['gate'] = 'BLOCKED'
        return result
    if root.tag != Q('TEI'):
        err('TEI_NAMESPACE_OR_ROOT')
    if root.get(X('id')) != 'LIT1340EnochE':
        err('RECORD_ID')
    ids = [e.get(X('id')) for e in root.iter() if e.get(X('id'))]
    duplicates = [i for i, n in collections.Counter(ids).items() if n > 1]
    if duplicates:
        err('DUPLICATE_XML_ID', detail=', '.join(duplicates))
    editions = root.findall('.//t:body/t:div[@type="edition"]', NS)
    edition_ids = [e.get(X('id')) for e in editions]
    if edition_ids != ['ed1', 'EOTCed']:
        err('EDITION_SET_OR_ORDER', detail=repr(edition_ids))
    spans = byte_locations(raw)
    elements = list(root.iter())
    if len(spans) != len(elements):
        err('SOURCE_LOCATION_COUNT')
        result['gate'] = 'BLOCKED'
        return result
    location_by_element = {id(el): span for el, span in zip(elements, spans)}

    def evidence(element, xpath, edition, chapter, line=None, occurrence=1):
        _, start_at, end_at = location_by_element[id(element)]
        raw_text = ''.join(element.itertext())
        key = f'{edition}/chapter/{chapter}' + (f'/line/{line}/occurrence/{occurrence}' if line is not None else '')
        return {'key': key, 'edition': edition, 'chapter': chapter, 'line': line,
                'occurrence': occurrence, 'xpath': xpath, 'byte_start': start_at, 'byte_end': end_at,
                'xml_fragment_sha256': sha256(raw[start_at:end_at]),
                'text_sha256': sha256(raw_text.encode('utf-8')), 'raw_text': raw_text,
                'text': normalized(raw_text), 'language': 'gez', 'semantic_status': 'UNPROVEN'}

    for edition in editions:
        eid = edition.get(X('id')) or ''
        if edition.get(X('lang')) != 'gez':
            err('EDITION_LANGUAGE', eid)
        chapters = edition.findall('.//t:div[@subtype="chapter"]', NS)
        numbers = [c.get('n') for c in chapters]
        if numbers != [str(i) for i in range(1, 109)]:
            err('CHAPTER_SEQUENCE', eid, repr(numbers))
        for chapter in chapters:
            number = chapter.get('n') or ''
            xpath = f"//t:div[@xml:id='{eid}']//t:div[@subtype='chapter'][@n='{number}']/t:ab"
            abs_ = chapter.findall('t:ab', NS)
            if len(abs_) != 1:
                err('CHAPTER_TEXT_BLOCK_COUNT', f'{eid}/{number}', str(len(abs_)))
                continue
            ab = abs_[0]
            if not normalized(''.join(ab.itertext())):
                err('EMPTY_CHAPTER_TEXT', f'{eid}/{number}')
            if any(e.tag not in (Q('ab'), Q('l')) for e in ab.iter()):
                err('UNSUPPORTED_INLINE_MARKUP', f'{eid}/{number}')
            result['chapters'].append(evidence(ab, xpath, eid, number))
            lines = ab.findall('t:l', NS)
            if eid == 'ed1' and lines:
                err('UNEXPECTED_LINE_SEGMENTATION', f'{eid}/{number}')
            if eid == 'EOTCed' and not lines:
                err('MISSING_LINE_SEGMENTATION', f'{eid}/{number}')
            labels = [l.get('n') for l in lines]
            if lines and labels != [str(i) for i in range(1, len(lines) + 1)]:
                warn('LINE_NUMBER_SEQUENCE', f'{eid}/{number}', repr(labels))
            occurrences = collections.Counter()
            for line in lines:
                label = line.get('n')
                if label is None:
                    err('MISSING_LINE_NUMBER', f'{eid}/{number}')
                occurrences[label] += 1
                if occurrences[label] > 1:
                    err('DUPLICATE_LINE_NUMBER', f'{eid}/{number}/{label}')
                if not normalized(''.join(line.itertext())):
                    err('EMPTY_LINE', f'{eid}/{number}/{label}')
                position = len([x for x in lines[:lines.index(line) + 1] if x.get('n') == label])
                lx = xpath + f"/t:l[@n='{label}'][{position}]"
                result['lines'].append(evidence(line, lx, eid, number, label if label is not None else 'MISSING', position))
    payload = [(c['edition'], c['chapter'], c['text']) for c in result['chapters']]
    result['text_payload_sha256'] = sha256(json.dumps(payload, ensure_ascii=False, separators=(',', ':')).encode())
    result['gate'] = 'BLOCKED' if result['errors'] or result['byte_identity'] != 'MATCH' else 'NEEDS_REVIEW' if result['warnings'] else 'SNAPSHOT_VERIFIED'
    return result
