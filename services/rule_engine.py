import json
from pathlib import Path


TRUE_VALUES = {"si", "sí", "true", "1", "on", "yes"}


def load_requirements(path: Path):
    with path.open("r", encoding="utf-8") as fh:
        return json.load(fh)


def is_truthy(value):
    if isinstance(value, bool):
        return value
    if value is None:
        return False
    return str(value).strip().lower() in TRUE_VALUES


def requirement_applies(requirement, solution):
    rules = requirement.get("aplica_si") or []
    if "always" in rules:
        return True

    for rule in rules:
        if rule.startswith("stage:") and solution.get("etapa") == rule.split(":", 1)[1]:
            return True
        if is_truthy(solution.get(rule)):
            return True
    return False


def applicable_requirements(requirements, solution):
    return [req for req in requirements if requirement_applies(req, solution)]


def applicable_chapters(requirements, solution):
    chapters = {}
    for req in applicable_requirements(requirements, solution):
        chapter = req["capitulo"]
        chapters.setdefault(chapter, {"capitulo": chapter, "cantidad": 0, "motivos": []})
        chapters[chapter]["cantidad"] += 1
        chapters[chapter]["motivos"].append(req["por_que_aplica"])
    return list(chapters.values())

