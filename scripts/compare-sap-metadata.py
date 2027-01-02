"""Private complete element/attribute/text comparison of two bounded EDMX files.

Named siblings are matched by identity, not shifted array offsets. No approval
or business meaning is inferred. Comments/PIs/declarations are outside this XML
tree comparison; the separate raw-token comparison still accounts for bytes.
"""
import argparse
import difflib
import hashlib
import io
import json
from pathlib import Path
import re
import xml.etree.ElementTree as ET


def sha(data):
    return hashlib.sha256(data).hexdigest()


def parse(data):
    if len(data) > 10_000_000 or b'<!DOCTYPE' in data.upper() or b'<!ENTITY' in data.upper():
        raise ValueError('METADATA_INPUT_UNSUPPORTED')
    bindings = sorted(set(ET.iterparse(io.BytesIO(data), events=['start-ns']).__iter__()))
    root = ET.fromstring(data)
    if root.tag != '{http://schemas.microsoft.com/ado/2007/06/edmx}Edmx':
        raise ValueError('METADATA_ROOT_INVALID')
    return root, bindings


def children(node):
    result = {}
    counters = {}
    for child in node:
        label = child.tag.rsplit('}', 1)[-1]
        identity = None
        for key in ['Name', 'Namespace', 'Target', 'Term', 'Property', 'Role']:
            if key in child.attrib:
                identity = key + '=' + child.attrib[key] + ';Qualifier=' + child.get('Qualifier', '')
                break
        if label == 'Reference':
            included = [(c.get('Namespace'), c.get('Alias')) for c in child if c.tag.rsplit('}', 1)[-1] == 'Include']
            if included:
                identity = 'Include=' + json.dumps(included)
        if identity is None:
            index = counters.get(child.tag, 0)
            counters[child.tag] = index + 1
            identity = 'position=' + str(index)
        elif label == 'Annotations':
            # Separate annotation groups may legally share Target/Qualifier.
            group = (child.tag, identity)
            index = counters.get(group, 0)
            counters[group] = index + 1
            identity += ';group=' + str(index)
        key = (child.tag, identity)
        if key in result:
            raise ValueError('DUPLICATE_MEMBER_IDENTITY')
        result[key] = child
    return result


def compare(original, current):
    old, old_ns = parse(original)
    new, new_ns = parse(current)
    changes = []
    orders = []
    text = lambda s: '' if s is None or s.isspace() else s

    def walk(a, b, path):
        if a.tag != b.tag:
            changes.append({'kind': 'tag', 'path': path, 'old': a.tag, 'new': b.tag})
        for attr in sorted(set(a.attrib) | set(b.attrib)):
            if a.get(attr) != b.get(attr):
                changes.append({'kind': 'attribute', 'path': path, 'attribute': attr, 'old': a.get(attr), 'new': b.get(attr)})
        for field in ['text', 'tail']:
            if text(getattr(a, field)) != text(getattr(b, field)):
                changes.append({'kind': field, 'path': path, 'old': getattr(a, field), 'new': getattr(b, field)})
        ca, cb = children(a), children(b)
        common = set(ca) & set(cb)
        if [k for k in ca if k in common] != [k for k in cb if k in common]:
            orders.append(path)
        for key in sorted(set(ca) | set(cb)):
            child_path = path + '/' + key[0].rsplit('}', 1)[-1] + '[' + key[1] + ']'
            if key not in ca:
                changes.append({'kind': 'added_element', 'path': child_path, 'xml': ET.tostring(cb[key], encoding='unicode')})
            elif key not in cb:
                changes.append({'kind': 'removed_element', 'path': child_path, 'xml': ET.tostring(ca[key], encoding='unicode')})
            else:
                walk(ca[key], cb[key], child_path)
    walk(old, new, '/Edmx')
    # Lossless tokenization: every byte is covered, including comments and XML declaration.
    ta, tb = re.split(b'(?=<)', original), re.split(b'(?=<)', current)
    raw = []
    reconstructed = []
    for tag, i, j, k, l in difflib.SequenceMatcher(a=ta, b=tb, autojunk=False).get_opcodes():
        reconstructed.extend(ta[i:j] if tag == 'equal' else tb[k:l])
        if tag != 'equal':
            left, right = b''.join(ta[i:j]), b''.join(tb[k:l])
            raw.append({'kind': tag, 'oldBytes': len(left), 'newBytes': len(right), 'oldSha256': sha(left), 'newSha256': sha(right)})
    if b''.join(reconstructed) != current:
        raise ValueError('RAW_RECONSTRUCTION_FAILED')
    return {
        'version': 1, 'originalSha256': sha(original), 'currentSha256': sha(current),
        'originalBytes': len(original), 'currentBytes': len(current), 'rawEqual': original == current,
        'originalElements': sum(1 for _ in old.iter()), 'currentElements': sum(1 for _ in new.iter()),
        'namespaceBindingsEqual': old_ns == new_ns,
        'namespaceBindings': {'old': old_ns, 'new': new_ns} if old_ns != new_ns else None,
        'changes': changes, 'siblingOrderChanges': orders, 'rawChangedBlocks': raw,
        'rawReconstructionVerified': True,
        'treeEqualWithinScope': not changes and not orders and old_ns == new_ns,
        'scope': 'expanded element names, all attributes, significant text/tails, named identities, sibling order, namespace bindings; raw token accounting separately',
        'profileApproval': 'unproven', 'releaseAuthority': 'none',
    }


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('original')
    parser.add_argument('current')
    parser.add_argument('--out', required=True, help='Private report path; contains original XML fragments.')
    args = parser.parse_args()
    report = compare(Path(args.original).read_bytes(), Path(args.current).read_bytes())
    Path(args.out).write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps({k: report[k] for k in ['originalSha256', 'currentSha256', 'originalBytes', 'currentBytes', 'originalElements', 'currentElements', 'namespaceBindingsEqual', 'treeEqualWithinScope', 'rawReconstructionVerified']}))
    print(json.dumps({'changeKinds': {kind: sum(c['kind'] == kind for c in report['changes']) for kind in sorted(set(c['kind'] for c in report['changes']))}, 'rawChangedBlocks': len(report['rawChangedBlocks']), 'siblingOrderChanges': len(report['siblingOrderChanges'])}))
