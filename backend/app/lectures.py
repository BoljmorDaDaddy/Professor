"""Researcher retrieval from publisher lecture indexes and reviewed course material."""
import json
import re
from functools import lru_cache
from html import unescape
from pathlib import Path

import httpx
from pydantic import BaseModel, Field


class Lecture(BaseModel):
    title: str
    publisher: str
    url: str
    evidence_url: str
    basis: str
    notes: list[str]


class LectureQuery(BaseModel):
    question: str = Field(max_length=4000)
    concept: str = Field(default="", max_length=160)


class LectureSearch(BaseModel):
    lectures: list[Lecture]
    unavailable: list[str]


CATALOG = Path(__file__).resolve().parents[2] / "content/study-videos.json"
COURSES = {
    "CS50x": "https://cs50.harvard.edu/x/2025/",
    "CS50 AI": "https://cs50.harvard.edu/ai/",
}
# Reviewed paraphrases from the official notes at notes/{week}/.
GUIDES = {
    ("CS50x", "0"): ("scratch|cs50 introduction", ["Break a problem into precise steps. Scratch blocks let you test sequences, conditions and loops."]),
    ("CS50x", "1"): ("c programming", ["Compiling translates C source into a program a computer can execute."]),
    ("CS50x", "2"): ("array|arrays", ["An array stores a sequence of values of one type in adjacent memory locations."]),
    ("CS50x", "6"): ("python", ["Python can express loops and functions compactly. Test what each operation does to its inputs."]),
    ("CS50x", "7"): ("sql|database", ["A join combines related rows from tables. Use their shared key to describe the relationship."]),
    ("CS50x", "8"): ("html|css|javascript|web development", ["HTML describes a page’s structure, CSS its presentation, and JavaScript its interactive behavior."]),
    ("CS50x", "9"): ("flask", ["A Flask route connects an incoming request to Python code that constructs the response."]),
    ("CS50x", "3"): ("binary search|sorting|merge sort|bubble sort|algorithm|algorithms", [
        "Binary search needs sorted input. Each comparison discards half the remaining candidates.",
        "Compare algorithms by how the number of operations grows with input size."]),
    ("CS50x", "4"): ("memory|pointer|pointers|allocation", [
        "A pointer holds an address. Dereferencing it accesses the value stored there."]),
    ("CS50x", "5"): ("linked list|hash table|data structures", [
        "A linked list can grow one node at a time, but reaching a particular node requires following links."]),
    ("CS50 AI", "0"): ("graph search|breadth first|depth first|bfs|dfs|heuristic|search", [
        "The frontier holds states waiting to be explored. A queue explores by depth, while a stack follows one branch first.",
        "Breadth-first search finds a path with the fewest edges when each step has the same cost."]),
    ("CS50 AI", "1"): ("logic|knowledge|inference", [
        "A query follows from a knowledge base if it holds in every model where the knowledge base is true."]),
    ("CS50 AI", "2"): ("probability|bayes|uncertainty", [
        "Conditioning updates a probability using the evidence already observed."]),
    ("CS50 AI", "3"): ("constraints|optimization|hill climbing", [
        "Hill climbing improves a candidate using nearby states and can stop at a local optimum."]),
    ("CS50 AI", "4"): ("machine learning|classification|supervised learning", [
        "Evaluate a learned hypothesis on held-out examples to measure how well it generalizes."]),
    ("CS50 AI", "5"): ("neural network|neural networks|backpropagation|deep learning", [
        "Training adjusts weights to reduce a loss. Backpropagation supplies gradients for those updates."]),
    ("CS50 AI", "6"): ("nlp|natural language|transformer|language", [
        "Attention lets a model weight other tokens when building a representation of a word in context."]),
}
INDEX_ENTRY = re.compile(r'<a href="weeks/(\d+)/">([^<]+)</a>([^<]*)</li>')


@lru_cache(maxsize=2)
def course_index(course: str) -> tuple:
    response = httpx.get(COURSES[course], timeout=3)
    response.raise_for_status()
    entries = tuple((week, unescape((after.strip() or inside).strip()))
                    for week, inside, after in INDEX_ENTRY.findall(response.text))
    if not entries:
        raise ValueError("Unrecognized lecture index")
    return entries


def words(text: str) -> str:
    return " " + " ".join(re.findall(r"[a-z0-9]+", text.lower())) + " "


def score(query: str, phrases: list[str]) -> int:
    return max((len(words(p).split()) for p in phrases if words(p) in query), default=0)


@lru_cache(maxsize=1)
def library() -> list[dict]:
    return json.loads(CATALOG.read_text(encoding="utf8"))


def class_lectures(concept: str | None) -> list[Lecture]:
    return [Lecture(**row) for row in library() if concept in row["concepts"]]


OFFLINE_TITLES = {
    "CS50 AI": ["Search", "Knowledge", "Uncertainty", "Optimization", "Learning", "Neural Networks", "Language"],
    "CS50x": ["Scratch", "C", "Arrays", "Algorithms", "Memory", "Data Structures", "Python", "SQL", "HTML, CSS, JavaScript", "Flask", "The End"],
}


def find_lectures(request: LectureQuery) -> LectureSearch:
    query = words(request.question)
    ranked = []
    for row in library():
        points = score(query, row["tags"] + row["concepts"] + [row["title"], row["publisher"].split(" · ")[0]])
        if points:
            ranked.append((points, Lecture(**row)))
    unavailable = []
    contextual = class_lectures(request.concept)
    for course, base in COURSES.items():
        try:
            entries = course_index(course)
        except (httpx.HTTPError, ValueError):
            unavailable.append(course)
            # Known official pages remain usable when their index is offline.
            entries = [(str(i), title) for i, title in enumerate(OFFLINE_TITLES[course]) if (course, str(i)) in GUIDES]
        for week, title in entries:
            aliases, notes = GUIDES.get((course, week), ("", []))
            points = score(query, [title] + [p for p in aliases.split("|") if p])
            if not points and week == "0" and request.question.strip().lower() in {"cs50", "cs50x", "cs50 ai"}:
                points = int(course == ("CS50 AI" if "ai" in query else "CS50x"))
            if not points:
                continue
            ranked.append((points, Lecture(title=title, publisher=f"Harvard · {course}",
                url=f"{base}weeks/{week}/", evidence_url=f"{base}notes/{week}/",
                basis="Official lecture notes", notes=notes)))
    ranked.sort(key=lambda item: -item[0])
    results = [lecture for _, lecture in ranked[:3]]
    context_request = re.sub(r"\b(a|an|the|is|are|there|do|you|have|me|us|i|can|could|would|to|for|on|about|from|of|this|that|current|my|class|topic|lesson|where|what|which|please|find|show|give|watch|suggest|recommend|any|some|lecture[s]?|video[s]?|link[s]?|yt|youtube)\b", "", query).strip()
    if not results and not context_request:
        results = contextual
    return LectureSearch(lectures=results, unavailable=unavailable)
