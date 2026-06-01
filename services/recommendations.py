def top_recommendations(assessments, limit=3):
    priority_order = {"Alta": 0, "Media": 1, "Baja": 2}
    pending = [item for item in assessments if item["estado"] in {"Pendiente", "No cumple", "Parcial"}]
    pending.sort(key=lambda item: (priority_order.get(item["prioridad"], 9), item["etapa"], item["capitulo"]))
    return pending[:limit]


def executive_reading(chapter_progress):
    if not chapter_progress:
        return "Todavia no hay requisitos aplicables para interpretar."
    weakest = min(chapter_progress, key=lambda item: item["avance"])
    strongest = max(chapter_progress, key=lambda item: item["avance"])
    if weakest["avance"] == strongest["avance"]:
        return "El avance esta parejo entre los capitulos aplicables; conviene priorizar los pendientes de mayor prioridad."
    return (
        f"La solucion muestra mejor avance en {strongest['capitulo']} "
        f"y requiere atencion en {weakest['capitulo']}."
    )

