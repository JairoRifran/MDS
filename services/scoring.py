SCORES = {
    "Cumple": 100,
    "Parcial": 50,
    "No cumple": 0,
    "Pendiente": 0,
}


def progress_for_assessments(assessments):
    scored = [item for item in assessments if item["estado"] != "No aplica"]
    if not scored:
        return 0
    return round(sum(SCORES.get(item["estado"], 0) for item in scored) / len(scored))


def progress_by_chapter(assessments):
    chapters = {}
    for item in assessments:
        chapters.setdefault(item["capitulo"], []).append(item)
    return [
        {"capitulo": chapter, "avance": progress_for_assessments(items), "total": len(items)}
        for chapter, items in sorted(chapters.items())
    ]


def next_step(assessments):
    priority_order = {"Alta": 0, "Media": 1, "Baja": 2}
    pending = [item for item in assessments if item["estado"] in {"Pendiente", "No cumple", "Parcial"}]
    pending.sort(key=lambda item: (priority_order.get(item["prioridad"], 9), item["etapa"], item["titulo"]))
    if not pending:
        return "Mantener evidencias actualizadas"
    return pending[0]["titulo"]

