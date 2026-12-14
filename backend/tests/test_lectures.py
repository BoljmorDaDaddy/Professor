import httpx

from backend.app import lectures
from backend.app.lectures import LectureQuery, find_lectures


def test_explicit_subject_overrides_open_lesson(monkeypatch):
    monkeypatch.setattr(lectures, "course_index", lambda course: [("3", "Algorithms")] if course == "CS50x" else [])
    result = find_lectures(LectureQuery(question="CS50 lecture on binary search", concept="k8s-scheduling"))
    first = result.lectures[0]
    assert first.title == "Algorithms"
    assert first.evidence_url.endswith("/notes/3/")
    assert "sorted" in first.notes[0]


def test_index_outage_and_context(monkeypatch):
    def offline(course):
        raise httpx.ConnectError("offline")

    monkeypatch.setattr(lectures, "course_index", offline)
    def search(question):
        return find_lectures(LectureQuery(question=question, concept="raft-consensus"))
    assert search("Where can I watch a video about this topic?").lectures[0].publisher.startswith("USENIX")
    assert not search("lecture on pottery").lectures
    result = search("lecture about neural networks")
    assert result.lectures[0].title == "Neural Networks"
    assert result.unavailable == ["CS50x", "CS50 AI"]
