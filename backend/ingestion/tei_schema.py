"""Pinned local RNG/Schematron engine. Optional dependencies, no downloads."""
import copy
import hashlib
from pathlib import Path
from tempfile import TemporaryDirectory

SCHEMA_SHA = '19d9bfd8c7b940c8466ebe8bfa07512f5b0f95f7e09b113d45d44c4bf95b3e3c'
COMPILER = {
    'iso_svrl_for_xslt2.xsl': '0588d617924a0686255f6d182633d434c7986d561be8fcc3b363907d3f671b26',
    'iso_schematron_skeleton_for_saxon.xsl': '95f3195d9f437ea8ff5f75d1a27f4e68ae20b236fe0d4a217bb4209f498a10a3',
}
SCH = 'http://purl.oclc.org/dsdl/schematron'
NS = {'s': SCH, 'r': 'http://relaxng.org/ns/structure/1.0', 'v': 'http://purl.oclc.org/dsdl/svrl'}


def pinned(path, digest):
    with Path(path).open('rb') as stream:
        data = stream.read(4 * 1024 * 1024 + 1)
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError(f'Pinned schema resource mismatch: {Path(path).name}')
    return data


class PinnedTEISchemaValidator:
    """One engine per local processing session; schema evidence has no release authority."""

    def __init__(self, schema_path, compiler_directory):
        from lxml import etree
        from saxonche import PySaxonProcessor
        self.etree = etree
        schema = pinned(schema_path, SCHEMA_SHA)
        directory = Path(compiler_directory).resolve()
        resources = {name: pinned(directory / name, digest) for name, digest in COMPILER.items()}
        parser = etree.XMLParser(resolve_entities=False, no_network=True)
        grammar = etree.fromstring(schema, parser)
        if grammar.xpath('//r:include|//r:externalRef|//s:include|//s:pattern[@abstract]|//s:rule[@abstract]', namespaces=NS):
            raise ValueError('Schema must be self-contained and concrete')
        self.rng = etree.RelaxNG(grammar)
        root = etree.Element('{' + SCH + '}schema', nsmap={'sch': SCH}, queryBinding='xslt2')
        prefixes = {}
        for el in grammar.iter():
            for prefix, uri in el.nsmap.items():
                if prefix and prefix not in ('sch', 'xml'):
                    if prefix in prefixes and prefixes[prefix] != uri:
                        raise ValueError('Ambiguous namespace prefix')
                    prefixes[prefix] = uri
        for prefix, uri in prefixes.items():
            etree.SubElement(root, '{' + SCH + '}ns', prefix=prefix, uri=uri)
        for pattern in grammar.xpath('//s:pattern', namespaces=NS):
            root.append(copy.deepcopy(pattern))
        if len(root.xpath('.//s:assert|.//s:report', namespaces=NS)) != 128:
            raise ValueError('Unexpected condition count')
        self.proc = PySaxonProcessor(license=False)
        xslt = self.proc.new_xslt30_processor()
        with TemporaryDirectory(prefix='petraplan-tei-schema-') as temp:
            temp = Path(temp)
            # Compile the exact checked bytes, not a second read of mutable inputs.
            for name, data in resources.items():
                (temp / name).write_bytes(data)
            extracted = temp / 'schema.sch'
            extracted.write_bytes(etree.tostring(root, encoding='UTF-8', xml_declaration=True))
            compiler = xslt.compile_stylesheet(stylesheet_file=str(temp / 'iso_svrl_for_xslt2.xsl'))
            generated = temp / 'validator.xsl'
            compiler.transform_to_file(source_file=str(extracted), output_file=str(generated))
            self.validator = xslt.compile_stylesheet(stylesheet_file=str(generated))

    def assess(self, data):
        etree = self.etree
        result = {'status': 'ERROR', 'source_sha256': hashlib.sha256(data).hexdigest(),
                  'schema_sha256': SCHEMA_SHA, 'compiler_sha256': dict(COMPILER),
                  'conditions_compiled': 128, 'processor': self.proc.version,
                  'errors': [], 'findings': []}
        try:
            if len(data) > 2 * 1024 * 1024 or b'<!DOCTYPE' in data.upper() or b'<!ENTITY' in data.upper():
                raise ValueError('Unsupported schema input')
            text = data.decode('utf-8-sig', errors='strict')
            source = etree.fromstring(data, etree.XMLParser(resolve_entities=False, no_network=True))
            rng_ok = self.rng.validate(source)
            result['rng_passed'] = rng_ok
            result['errors'] = [{'line': e.line, 'message': e.message} for e in self.rng.error_log]
            node = self.proc.parse_xml(xml_text=text)
            svrl_text = self.validator.transform_to_string(xdm_node=node)
            svrl = etree.fromstring(svrl_text.encode(), etree.XMLParser(resolve_entities=False, no_network=True))
            result['findings'] = [
                {'kind': etree.QName(e).localname, **dict(e.attrib),
                 'text': ' '.join(e.xpath('string(v:text)', namespaces=NS).split())}
                for e in svrl.xpath('//v:failed-assert|//v:successful-report', namespaces=NS)]
            result['active_patterns'] = len(svrl.xpath('//v:active-pattern', namespaces=NS))
            result['fired_rule_events'] = len(svrl.xpath('//v:fired-rule', namespaces=NS))
            result['status'] = 'PASS' if rng_ok and not result['findings'] else 'FAIL'
        except Exception as error:
            result['errors'].append({'message': str(error)})
        return result
