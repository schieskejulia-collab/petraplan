"""Reproduce the pinned Henoch RNG + embedded Schematron evidence run.

Optional local verifier; not wired into ingestion or release authorization.
Dependencies: lxml==6.1.1, saxonche==13.1.1. No automatic downloads.
"""
import argparse
import copy
import hashlib
import json
from pathlib import Path
from lxml import etree
from saxonche import PySaxonProcessor

SOURCE_SHA = '61dd5b372894e54c10f661740d0dd3fbfbfaeef4c99c55690eed4b4aae03f6d9'
SCHEMA_SHA = '19d9bfd8c7b940c8466ebe8bfa07512f5b0f95f7e09b113d45d44c4bf95b3e3c'
COMPILER = {
    'iso_svrl_for_xslt2.xsl': '0588d617924a0686255f6d182633d434c7986d561be8fcc3b363907d3f671b26',
    'iso_schematron_skeleton_for_saxon.xsl': '95f3195d9f437ea8ff5f75d1a27f4e68ae20b236fe0d4a217bb4209f498a10a3',
}
SCH = 'http://purl.oclc.org/dsdl/schematron'
NS = {'s': SCH, 'r': 'http://relaxng.org/ns/structure/1.0', 'v': 'http://purl.oclc.org/dsdl/svrl'}


def pinned(path, expected):
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != expected:
        raise ValueError(f'Pinned digest mismatch: {path.name}')
    return data


def summarize(path):
    tree = etree.parse(str(path), etree.XMLParser(resolve_entities=False, no_network=True))
    findings = [{'kind': etree.QName(e).localname, **dict(e.attrib),
                 'text': ' '.join(e.xpath('string(v:text)', namespaces=NS).split())}
                for e in tree.xpath('//v:failed-assert|//v:successful-report', namespaces=NS)]
    return {'active_patterns': len(tree.xpath('//v:active-pattern', namespaces=NS)),
            'fired_rule_events': len(tree.xpath('//v:fired-rule', namespaces=NS)),
            'failed_asserts': len(tree.xpath('//v:failed-assert', namespaces=NS)),
            'successful_reports': len(tree.xpath('//v:successful-report', namespaces=NS)),
            'findings': findings}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--schema', type=Path, required=True)
    parser.add_argument('--compiler-directory', type=Path, required=True)
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    source_path = Path(__file__).resolve().parents[1] / 'backend/tests/fixtures/tei/LIT1340EnochE.xml'
    source = pinned(source_path, SOURCE_SHA)
    schema = pinned(args.schema, SCHEMA_SHA)
    for name, digest in COMPILER.items():
        pinned(args.compiler_directory / name, digest)
    xml_parser = etree.XMLParser(resolve_entities=False, no_network=True)
    grammar = etree.fromstring(schema, xml_parser)
    if grammar.xpath('//r:include|//r:externalRef|//s:include|//s:pattern[@abstract]|//s:rule[@abstract]', namespaces=NS):
        raise ValueError('This pinned verifier requires a self-contained, concrete grammar')
    rng = etree.RelaxNG(grammar)
    rng_ok = rng.validate(etree.fromstring(source, xml_parser))
    sch = etree.Element('{' + SCH + '}schema', nsmap={'sch': SCH}, queryBinding='xslt2')
    prefixes = {}
    for el in grammar.iter():
        for prefix, uri in el.nsmap.items():
            if prefix and prefix not in ('sch', 'xml'):
                if prefix in prefixes and prefixes[prefix] != uri:
                    raise ValueError('Ambiguous namespace prefix')
                prefixes[prefix] = uri
    for prefix, uri in prefixes.items():
        etree.SubElement(sch, '{' + SCH + '}ns', prefix=prefix, uri=uri)
    for pattern in grammar.xpath('//s:pattern', namespaces=NS):
        sch.append(copy.deepcopy(pattern))
    conditions = len(sch.xpath('.//s:assert|.//s:report', namespaces=NS))
    if conditions != 128:
        raise ValueError('Unexpected embedded condition count')
    args.output.mkdir(parents=True, exist_ok=False)
    extracted = args.output / 'extracted.sch'
    extracted.write_bytes(etree.tostring(sch, encoding='UTF-8', xml_declaration=True))
    control = etree.fromstring(source, xml_parser)
    control.xpath('//t:change[@when]', namespaces={'t': 'http://www.tei-c.org/ns/1.0'})[0].set('notBefore', '2016-01-01')
    control_path = args.output / 'control-conflicting-date.xml'
    control_path.write_bytes(etree.tostring(control, encoding='UTF-8', xml_declaration=True))
    with PySaxonProcessor(license=False) as proc:
        processor = proc.new_xslt30_processor()
        compiler = processor.compile_stylesheet(stylesheet_file=str(args.compiler_directory / 'iso_svrl_for_xslt2.xsl'))
        generated = args.output / 'validator.xsl'
        compiler.transform_to_file(source_file=str(extracted), output_file=str(generated))
        validator = processor.compile_stylesheet(stylesheet_file=str(generated))
        validator.transform_to_file(source_file=str(source_path), output_file=str(args.output / 'original.svrl.xml'))
        validator.transform_to_file(source_file=str(control_path), output_file=str(args.output / 'control.svrl.xml'))
        version = proc.version
    original, negative = summarize(args.output / 'original.svrl.xml'), summarize(args.output / 'control.svrl.xml')
    control_ok = any('@when attribute cannot be used' in f['text'] for f in negative['findings'])
    report = {'source_sha256': SOURCE_SHA, 'schema_sha256': SCHEMA_SHA,
              'compiler_sha256': COMPILER, 'processor': version,
              'rng_passed': rng_ok, 'rng_errors': [e.message for e in rng.error_log],
              'embedded_conditions_compiled': conditions, 'original': original,
              'control': negative, 'control_detected': control_ok,
              'source_unchanged': hashlib.sha256(source_path.read_bytes()).hexdigest() == SOURCE_SHA,
              'scope': 'Local schema evidence only; no translation, historical truth, runtime integration or release approval.'}
    (args.output / 'result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n')
    print(json.dumps(report, ensure_ascii=False, indent=2))
    if not rng_ok or original['findings'] or not control_ok or not report['source_unchanged']:
        raise SystemExit(1)


if __name__ == '__main__':
    main()
