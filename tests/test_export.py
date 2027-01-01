"""Automated tests for Mermaid, SVG, and JSON exporters plus import validation."""

from __future__ import annotations

from exporters.json_exporter import export_json, import_json
from exporters.mermaid_exporter import export_mermaid
from exporters.svg_exporter import export_svg
from graph.graph_models import EdgeModel, GraphModel, NodeModel


def _sample_graph() -> GraphModel:
    return GraphModel(
        nodes=[
            NodeModel.create("n1", "Start", "circle", 50, 100),
            NodeModel.create("n2", "Check <Auth>", "diamond", 240, 100),
            NodeModel.create("n3", "Done", "rect", 460, 100),
        ],
        edges=[
            EdgeModel(id="e1", source="n1", target="n2"),
            EdgeModel(id="e2", source="n2", target="n3", label="Yes"),
        ],
    )


def test_mermaid_export_shapes_and_labels():
    mmd = export_mermaid(_sample_graph(), direction="TD")
    assert mmd.startswith("flowchart TD\n")
    assert 'n1(("Start"))' in mmd
    assert 'n2{"Check Auth"}' in mmd
    assert 'n3["Done"]' in mmd
    assert 'n2 -->|"Yes"| n3' in mmd


def test_svg_export_contains_distinct_shapes_and_escaping():
    svg = export_svg(_sample_graph())
    assert svg.startswith('<?xml version="1.0"')
    assert "<ellipse" in svg
    assert "<polygon" in svg
    assert "<rect" in svg
    assert "Check &lt;Auth&gt;" in svg
    assert "Yes" in svg


def test_json_export_import_roundtrip():
    orig = _sample_graph()
    raw = export_json(orig)
    loaded, err = import_json(raw)
    assert err is None
    assert loaded is not None
    assert len(loaded.nodes) == 3
    assert len(loaded.edges) == 2


def test_invalid_json_and_duplicate_ids_rejected():
    graph, err = import_json("{not valid json")
    assert graph is None and err is not None

    graph, err = import_json('{"nodes": [], "wrong": []}')
    assert graph is None and err is not None

    dup = '{"nodes":[{"id":"a","label":"1"},{"id":"a","label":"2"}],"edges":[]}'
    graph, err = import_json(dup)
    assert graph is None and "Duplicate node id" in (err or "")
