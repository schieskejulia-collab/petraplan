import importlib.util
import json
from pathlib import Path
import unittest

module_path = Path(__file__).resolve().parents[1] / "sap-metadata-summary.py"
spec = importlib.util.spec_from_file_location("sap_metadata_summary", module_path)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def xml(content):
    return ('<edmx:Edmx xmlns:edmx="http://schemas.microsoft.com/ado/2007/06/edmx" xmlns="http://schemas.microsoft.com/ado/2008/09/edm"><edmx:DataServices><Schema Namespace="API_SALES_ORDER_SRV">' + content + '</Schema></edmx:DataServices></edmx:Edmx>').encode()


class MetadataSummaryTests(unittest.TestCase):
    def test_known_fields_and_types_are_observed_without_approval(self):
        summary = module.summarize(xml('<EntityType Name="A_SalesOrderType"><Key><PropertyRef Name="SalesOrder"/></Key><Property Name="SalesOrder" Type="Edm.String" Nullable="false" MaxLength="10"/></EntityType>'))
        entity = summary['entityTypes']['A_SalesOrderType']
        self.assertEqual(entity['keys'], ['SalesOrder'])
        self.assertFalse(entity['properties']['SalesOrder']['nullable'])
        self.assertEqual(entity['properties']['SalesOrder']['MaxLength'], '10')
        self.assertFalse(summary['entityTypes']['A_SalesOrderItemType']['present'])
        self.assertEqual(summary['profileApproval'], 'unproven')

    def test_arbitrary_xml_names_values_and_types_never_enter_report(self):
        secret = 'constructed-sensitive-marker'
        summary = module.summarize(xml(f'<EntityType Name="A_SalesOrderType"><Key><PropertyRef Name="{secret}"/></Key><Property Name="SalesOrder" Type="{secret}" MaxLength="{secret}" Nullable="{secret}"/><Property Name="{secret}" Type="Edm.String"/><Annotation Term="private" String="{secret}"/></EntityType>'))
        self.assertNotIn(secret, json.dumps(summary))
        self.assertTrue(summary['entityTypes']['A_SalesOrderType']['unknownKeyPresent'])

    def test_navigation_target_uses_association_end_instead_of_guessing_by_name(self):
        summary = module.summarize(xml('<EntityType Name="A_SalesOrderType"><NavigationProperty Name="to_Item" Relationship="API_SALES_ORDER_SRV.Rel" ToRole="Items"/></EntityType><Association Name="Rel"><End Role="Items" Type="API_SALES_ORDER_SRV.A_SalesOrderItemType"/></Association>'))
        self.assertEqual(summary['entityTypes']['A_SalesOrderType']['navigations']['to_Item']['target'], 'A_SalesOrderItemType')

    def test_navigation_without_association_is_unresolved(self):
        summary = module.summarize(xml('<EntityType Name="A_SalesOrderItemType"><NavigationProperty Name="to_PricingElement" Relationship="private" ToRole="private"/></EntityType>'))
        self.assertEqual(summary['entityTypes']['A_SalesOrderItemType']['navigations']['to_PricingElement'], {'present': True, 'target': 'unresolved'})

    def test_duplicate_known_entities_and_properties_are_rejected(self):
        for content in ['<EntityType Name="A_SalesOrderType"/><EntityType Name="A_SalesOrderType"/>', '<EntityType Name="A_SalesOrderType"><Property Name="SalesOrder"/><Property Name="SalesOrder"/></EntityType>', '<Association Name="Rel"/><Association Name="Rel"/>']:
            with self.assertRaises(ValueError):
                module.summarize(xml(content))

    def test_doctype_and_entity_declarations_are_rejected(self):
        with self.assertRaisesRegex(ValueError, 'DTD_UNSUPPORTED'):
            module.summarize(b'<!DOCTYPE x [<!ENTITY x "private">]>' + xml(''))

    def test_wrong_namespace_malformed_xml_and_html_are_rejected(self):
        for body in [xml('').replace(b'API_SALES_ORDER_SRV', b'other'), b'<broken', b'<html/>']:
            with self.assertRaises(ValueError):
                module.summarize(body)

    def test_size_is_bounded_before_parsing(self):
        with self.assertRaisesRegex(ValueError, 'BODY_INVALID'):
            module.summarize(b' ' * 10_000_001)


if __name__ == '__main__':
    unittest.main()
