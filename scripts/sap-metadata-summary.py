"""Allowlisted structure summary of a bounded EDMX observation; never print raw XML."""
import json
import sys
import xml.etree.ElementTree as ET

EDM = "{http://schemas.microsoft.com/ado/2008/09/edm}"
EDMX = "{http://schemas.microsoft.com/ado/2007/06/edmx}"
NAMESPACE = "API_SALES_ORDER_SRV"
PROPERTIES = {
    "A_SalesOrderType": ["SalesOrder", "TotalNetAmount", "TransactionCurrency"],
    "A_SalesOrderItemType": ["SalesOrder", "SalesOrderItem", "RequestedQuantity", "RequestedQuantitySAPUnit", "NetAmount", "TransactionCurrency", "NetPriceAmount", "NetPriceQuantity", "NetPriceQuantityUnit"],
    "A_SalesOrderItemPrElementType": ["SalesOrder", "SalesOrderItem", "PricingProcedureStep", "PricingProcedureCounter", "ConditionType", "ConditionCalculationType", "ConditionBaseValue", "ConditionRateValue", "ConditionAmount", "ConditionCurrency", "ConditionQuantity", "ConditionQuantitySAPUnit", "ConditionInactiveReason", "ConditionIsForStatistics"],
}
NAVIGATIONS = {"A_SalesOrderType": ["to_Item"], "A_SalesOrderItemType": ["to_PricingElement"], "A_SalesOrderItemPrElementType": []}
TYPES = {"Edm.String", "Edm.Decimal", "Edm.Boolean", "Edm.DateTime", "Edm.DateTimeOffset", "Edm.Int32", "Edm.Int16", "Edm.Byte", "Edm.Guid", "Edm.Binary", "Edm.Time"}


def summarize(xml):
    if not isinstance(xml, bytes) or len(xml) > 10_000_000:
        raise ValueError("METADATA_BODY_INVALID")
    if b"<!DOCTYPE" in xml.upper() or b"<!ENTITY" in xml.upper():
        raise ValueError("METADATA_DTD_UNSUPPORTED")
    try:
        root = ET.fromstring(xml)
    except ET.ParseError:
        raise ValueError("METADATA_XML_INVALID") from None
    if root.tag != EDMX + "Edmx":
        raise ValueError("METADATA_EDMX_ROOT_INVALID")
    schemas = [s for s in root.iter(EDM + "Schema") if s.get("Namespace") == NAMESPACE]
    if len(schemas) != 1:
        raise ValueError("METADATA_SERVICE_SCHEMA_INVALID")
    schema = schemas[0]
    raw_associations = schema.findall(EDM + "Association")
    associations = {a.get("Name"): a for a in raw_associations}
    if len(associations) != len(raw_associations):
        raise ValueError("METADATA_DUPLICATE_ASSOCIATION")
    output = {}
    for name, fields in PROPERTIES.items():
        entities = [e for e in schema.findall(EDM + "EntityType") if e.get("Name") == name]
        if len(entities) > 1:
            raise ValueError("METADATA_DUPLICATE_ENTITY")
        if not entities:
            output[name] = {"present": False}
            continue
        entity = entities[0]
        properties = {}
        for field in fields:
            matches = [p for p in entity.findall(EDM + "Property") if p.get("Name") == field]
            if len(matches) > 1:
                raise ValueError("METADATA_DUPLICATE_PROPERTY")
            p = matches[0] if matches else None
            data = {"present": p is not None}
            if p is not None:
                data["type"] = p.get("Type") if p.get("Type") in TYPES else "unsupported"
                for attr in ["MaxLength", "Precision", "Scale"]:
                    v = p.get(attr)
                    if v is not None:
                        data[attr] = v if v.isascii() and v.isdigit() and len(v) <= 5 else "unsupported"
                data["nullable"] = {"true": True, "false": False, None: True}.get(p.get("Nullable"), "unsupported")
            properties[field] = data
        navigations = {}
        for nav in NAVIGATIONS[name]:
            matches = [n for n in entity.findall(EDM + "NavigationProperty") if n.get("Name") == nav]
            if len(matches) > 1:
                raise ValueError("METADATA_DUPLICATE_NAVIGATION")
            data = {"present": bool(matches), "target": "unresolved"}
            if matches:
                n = matches[0]
                prefix = NAMESPACE + "."
                relationship = n.get("Relationship", "")
                a = associations.get(relationship[len(prefix):]) if relationship.startswith(prefix) else None
                ends = [] if a is None else [e for e in a.findall(EDM + "End") if e.get("Role") == n.get("ToRole")]
                if len(ends) == 1:
                    target = ends[0].get("Type", "")
                    if target in [prefix + t for t in PROPERTIES]:
                        data["target"] = target[len(prefix):]
            navigations[nav] = data
        refs = entity.findall(EDM + "Key/" + EDM + "PropertyRef")
        # Only known names can leave the private raw response boundary.
        keys = [field for field in fields if any(r.get("Name") == field for r in refs)]
        output[name] = {"present": True, "keys": keys, "unknownKeyPresent": any(r.get("Name") not in fields for r in refs), "properties": properties, "navigations": navigations}
    return {"schema": NAMESPACE, "entityTypes": output, "profileApproval": "unproven", "consistency": "unproven"}


if __name__ == "__main__":
    try:
        result = summarize(sys.stdin.buffer.read(10_000_001))
        print(json.dumps(result, sort_keys=True))
    except Exception:
        # Raw XML, parser messages and arbitrary attribute values never enter logs.
        print("METADATA_STRUCTURE_REJECTED", file=sys.stderr)
        sys.exit(1)
