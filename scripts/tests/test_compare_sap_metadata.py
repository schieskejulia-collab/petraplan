import importlib.util
from pathlib import Path
import unittest

path = Path(__file__).resolve().parents[1] / 'compare-sap-metadata.py'
spec = importlib.util.spec_from_file_location('compare_sap_metadata', path)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def edmx(content):
    return ('<edmx:Edmx xmlns:edmx="http://schemas.microsoft.com/ado/2007/06/edmx" xmlns="http://schemas.microsoft.com/ado/2008/09/edm"><edmx:DataServices><Schema Namespace="TEST"><EntityType Name="Item">' + content + '</EntityType></Schema></edmx:DataServices></edmx:Edmx>').encode()


class ComparisonTests(unittest.TestCase):
    def test_formatting_and_attribute_order_do_not_change_element_contract(self):
        a = edmx('<Property Name="Q" Type="Edm.Decimal"/>')
        b = edmx('\n  <Property Type="Edm.Decimal" Name="Q"/>\n')
        r = module.compare(a, b)
        self.assertFalse(r['rawEqual'])
        self.assertTrue(r['treeEqualWithinScope'])
        self.assertTrue(r['rawReconstructionVerified'])

    def test_inserted_property_does_not_shift_existing_navigation_comparison(self):
        a = edmx('<Property Name="Q"/><NavigationProperty Name="to_Item"/>')
        b = edmx('<Property Name="Q"/><Property Name="Extra"/><NavigationProperty Name="to_Item"/>')
        r = module.compare(a, b)
        self.assertEqual([x['kind'] for x in r['changes']], ['added_element'])
        self.assertEqual(r['siblingOrderChanges'], [])

    def test_decimal_scale_change_is_not_classified_as_formatting(self):
        r = module.compare(edmx('<Property Name="Q" Scale="3"/>'), edmx('<Property Name="Q" Scale="2"/>'))
        self.assertFalse(r['treeEqualWithinScope'])
        self.assertEqual(r['changes'][0]['attribute'], 'Scale')
        self.assertEqual(r['changes'][0]['old'], '3')
        self.assertEqual(r['changes'][0]['new'], '2')

    def test_removed_property_and_member_reordering_remain_visible(self):
        a = edmx('<Property Name="Q"/><Property Name="P"/>')
        self.assertEqual(module.compare(a, edmx('<Property Name="P"/>'))['changes'][0]['kind'], 'removed_element')
        r = module.compare(a, edmx('<Property Name="P"/><Property Name="Q"/>'))
        self.assertEqual(r['changes'], [])
        self.assertEqual(len(r['siblingOrderChanges']), 1)
        self.assertFalse(r['treeEqualWithinScope'])

    def test_namespace_rebinding_is_not_silently_ignored(self):
        a = edmx('<Property xmlns:x="urn:first" Name="Q" Type="x.Value"/>')
        b = edmx('<Property xmlns:x="urn:second" Name="Q" Type="x.Value"/>')
        r = module.compare(a, b)
        self.assertFalse(r['namespaceBindingsEqual'])
        self.assertFalse(r['treeEqualWithinScope'])

    def test_duplicate_members_and_dtd_are_rejected(self):
        a = edmx('<Property Name="Q"/><Property Name="Q"/>')
        with self.assertRaisesRegex(ValueError, 'DUPLICATE_MEMBER'):
            module.compare(a, a)
        with self.assertRaisesRegex(ValueError, 'UNSUPPORTED'):
            module.compare(b'<!DOCTYPE x>' + edmx(''), edmx(''))


if __name__ == '__main__':
    unittest.main()
