import json

import pytest

from backend.app import packs
from backend.app.curriculum import concept_graph
from backend.app.tutor import required_concept


def test_repository_packs_are_valid_and_cover_the_initial_specialization():
    assert {"containers", "kubernetes", "networking", "distributed-systems"} <= set(packs.subject_ids())
    for subject_id in packs.subject_ids():
        assert packs.load_pack(subject_id)["concepts"]
        assert concept_graph(subject_id).nodes

    assert required_concept("How does Kubernetes decide which node receives a pod?") == "k8s-scheduling"
    assert required_concept("What mathematical optimization problem does resource scheduling resemble?") == "k8s-bin-packing"
    assert required_concept("How does etcd maintain distributed consistency?") == "raft-consensus"
    assert required_concept("How does DNS resolution work?") == "dns-resolution"


def test_second_subject_loads_without_agent_changes(tmp_path, monkeypatch):
    monkeypatch.setattr(packs, "ROOT", tmp_path)
    directory = tmp_path / "networking"
    directory.mkdir()
    (directory / "subject.json").write_text(json.dumps({"id": "networking", "title": "Networking"}))
    (directory / "concepts.json").write_text(json.dumps([
        {"id": "packets", "title": "Packets", "prerequisites": [], "keywords": ["packet"]},
        {"id": "dns", "title": "DNS resolution", "prerequisites": ["packets"], "keywords": ["dns", "domain name"]},
    ]))
    (directory / "sources.json").write_text(json.dumps([
        {"id": "rfc1035", "type": "rfc", "title": "Domain Names", "publisher": "IETF", "url": "https://www.rfc-editor.org/rfc/rfc1035", "locator": "Section 1", "excerpt": "Domain names", "retrieved_at": "2026-12-10", "concepts": ["dns"]}
    ]))
    packs.load_pack.cache_clear()
    try:
        graph = concept_graph("networking")

        assert list(graph.successors("packets")) == ["dns"]
        assert required_concept("How does DNS resolution work?") == "dns"
        assert packs.load_pack("networking")["sources"][0]["type"] == "rfc"
    finally:
        packs.load_pack.cache_clear()


def test_pack_rejects_source_for_unknown_concept(tmp_path, monkeypatch):
    monkeypatch.setattr(packs, "ROOT", tmp_path)
    directory = tmp_path / "broken"
    directory.mkdir()
    (directory / "subject.json").write_text(json.dumps({"id": "broken", "title": "Broken"}))
    (directory / "concepts.json").write_text("[]")
    (directory / "sources.json").write_text(json.dumps([{"concepts": ["missing"]}]))
    packs.load_pack.cache_clear()
    try:
        with pytest.raises(ValueError, match="unknown concept"):
            packs.load_pack("broken")
    finally:
        packs.load_pack.cache_clear()
