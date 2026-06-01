import csv
import io
from datetime import datetime


def build_csv(solution, assessments):
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["Reporte", solution["nombre"], datetime.now().strftime("%Y-%m-%d %H:%M")])
    writer.writerow([])
    writer.writerow(["Codigo", "Capitulo", "Etapa", "Prioridad", "Titulo", "Estado", "Responsable", "Evidencia"])
    for item in assessments:
        writer.writerow([
            item["codigo"],
            item["capitulo"],
            item["etapa"],
            item["prioridad"],
            item["titulo"],
            item["estado"],
            item.get("responsable") or item["responsable_sugerido"],
            item.get("evidencia") or "",
        ])
    return output.getvalue()

