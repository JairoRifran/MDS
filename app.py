import sqlite3
from datetime import datetime
from pathlib import Path

from flask import Flask, Response, flash, redirect, render_template, request, url_for

from config import DATABASE_PATH, REQUIREMENTS_PATH, SECRET_KEY
from services.recommendations import executive_reading, top_recommendations
from services.reports import build_csv
from services.rule_engine import applicable_chapters, applicable_requirements, load_requirements
from services.scoring import next_step, progress_by_chapter, progress_for_assessments


app = Flask(__name__)
app.config["SECRET_KEY"] = SECRET_KEY


FIELDS = [
    "nombre",
    "descripcion",
    "area",
    "responsable_producto",
    "responsable_tecnico",
    "etapa",
    "criticidad",
    "usa_datos_personales",
    "usa_datos_sensibles",
    "intercambia_organismos",
    "expone_api",
    "usa_nube_presidencia",
    "tiene_proveedor",
    "requiere_alta_disponibilidad",
    "publica_datos_abiertos",
    "usa_analitica",
]

BOOLEAN_FIELDS = {
    "usa_datos_personales",
    "usa_datos_sensibles",
    "intercambia_organismos",
    "expone_api",
    "usa_nube_presidencia",
    "tiene_proveedor",
    "requiere_alta_disponibilidad",
    "publica_datos_abiertos",
    "usa_analitica",
}


def get_db():
    DATABASE_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DATABASE_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    conn = get_db()
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS solutions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nombre TEXT NOT NULL,
            descripcion TEXT,
            area TEXT,
            responsable_producto TEXT,
            responsable_tecnico TEXT,
            etapa TEXT NOT NULL,
            criticidad TEXT,
            usa_datos_personales INTEGER DEFAULT 0,
            usa_datos_sensibles INTEGER DEFAULT 0,
            intercambia_organismos INTEGER DEFAULT 0,
            expone_api INTEGER DEFAULT 0,
            usa_nube_presidencia INTEGER DEFAULT 0,
            tiene_proveedor INTEGER DEFAULT 0,
            requiere_alta_disponibilidad INTEGER DEFAULT 0,
            publica_datos_abiertos INTEGER DEFAULT 0,
            usa_analitica INTEGER DEFAULT 0,
            fecha_creacion TEXT,
            fecha_actualizacion TEXT
        );

        CREATE TABLE IF NOT EXISTS assessments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            solution_id INTEGER NOT NULL,
            requirement_id TEXT NOT NULL,
            estado TEXT DEFAULT 'Pendiente',
            evidencia TEXT,
            observacion TEXT,
            responsable TEXT,
            fecha_compromiso TEXT,
            fecha_actualizacion TEXT,
            UNIQUE(solution_id, requirement_id),
            FOREIGN KEY(solution_id) REFERENCES solutions(id)
        );
        """
    )
    if conn.execute("SELECT COUNT(*) FROM solutions").fetchone()[0] == 0:
        seed_demo(conn)
    conn.commit()
    conn.close()


def seed_demo(conn):
    now = datetime.now().isoformat(timespec="seconds")
    demos = [
        {
            "nombre": "Agenda Web",
            "descripcion": "Agenda de turnos para atencion ciudadana.",
            "area": "Servicios digitales",
            "responsable_producto": "Ana Perez",
            "responsable_tecnico": "Equipo Web",
            "etapa": "Diseno",
            "criticidad": "Media",
            "usa_datos_personales": 1,
            "intercambia_organismos": 0,
            "expone_api": 0,
            "usa_nube_presidencia": 1,
            "tiene_proveedor": 1,
            "requiere_alta_disponibilidad": 0,
            "publica_datos_abiertos": 0,
            "usa_analitica": 0,
        },
        {
            "nombre": "Portal de Tramites",
            "descripcion": "Portal para iniciar y consultar tramites.",
            "area": "Atencion ciudadana",
            "responsable_producto": "Mario Silva",
            "responsable_tecnico": "Arquitectura",
            "etapa": "Desarrollo",
            "criticidad": "Alta",
            "usa_datos_personales": 1,
            "usa_datos_sensibles": 0,
            "intercambia_organismos": 1,
            "expone_api": 1,
            "usa_nube_presidencia": 1,
            "tiene_proveedor": 0,
            "requiere_alta_disponibilidad": 1,
            "publica_datos_abiertos": 0,
            "usa_analitica": 0,
        },
        {
            "nombre": "API de Consulta",
            "descripcion": "Servicio REST para consultas entre organismos.",
            "area": "Integraciones",
            "responsable_producto": "Laura Gomez",
            "responsable_tecnico": "Integraciones",
            "etapa": "Pruebas",
            "criticidad": "Alta",
            "usa_datos_personales": 0,
            "usa_datos_sensibles": 0,
            "intercambia_organismos": 1,
            "expone_api": 1,
            "usa_nube_presidencia": 0,
            "tiene_proveedor": 0,
            "requiere_alta_disponibilidad": 1,
            "publica_datos_abiertos": 0,
            "usa_analitica": 0,
        },
    ]
    for demo in demos:
        columns = ", ".join([*demo.keys(), "fecha_creacion", "fecha_actualizacion"])
        placeholders = ", ".join(["?"] * (len(demo) + 2))
        conn.execute(
            f"INSERT INTO solutions ({columns}) VALUES ({placeholders})",
            [*demo.values(), now, now],
        )


def row_to_dict(row):
    return dict(row) if row else None


def solution_payload(form):
    payload = {}
    for field in FIELDS:
        if field in BOOLEAN_FIELDS:
            payload[field] = 1 if form.get(field) == "si" else 0
        else:
            payload[field] = form.get(field, "").strip()
    return payload


def ensure_assessments(conn, solution):
    requirements = load_requirements(REQUIREMENTS_PATH)
    applicable = applicable_requirements(requirements, solution)
    now = datetime.now().isoformat(timespec="seconds")
    for req in applicable:
        conn.execute(
            """
            INSERT OR IGNORE INTO assessments
            (solution_id, requirement_id, estado, fecha_actualizacion)
            VALUES (?, ?, 'Pendiente', ?)
            """,
            (solution["id"], req["id"], now),
        )
    conn.commit()


def assessments_for_solution(conn, solution):
    ensure_assessments(conn, solution)
    requirements = {item["id"]: item for item in load_requirements(REQUIREMENTS_PATH)}
    rows = conn.execute(
        "SELECT * FROM assessments WHERE solution_id = ? ORDER BY id",
        (solution["id"],),
    ).fetchall()
    items = []
    for row in rows:
        req = requirements.get(row["requirement_id"])
        if not req:
            continue
        item = {**req, **dict(row)}
        items.append(item)
    return items


@app.before_request
def before_request():
    init_db()


@app.route("/")
def dashboard():
    conn = get_db()
    rows = conn.execute("SELECT * FROM solutions ORDER BY fecha_actualizacion DESC").fetchall()
    solutions = []
    for row in rows:
        solution = row_to_dict(row)
        assessments = assessments_for_solution(conn, solution)
        solution["avance"] = progress_for_assessments(assessments)
        solution["proximo_paso"] = next_step(assessments)
        solution["capitulos"] = len({item["capitulo"] for item in assessments})
        solutions.append(solution)
    conn.close()
    return render_template("dashboard.html", solutions=solutions)


@app.route("/soluciones/nueva", methods=["GET", "POST"])
def nueva_solucion():
    if request.method == "POST":
        payload = solution_payload(request.form)
        payload["fecha_creacion"] = datetime.now().isoformat(timespec="seconds")
        payload["fecha_actualizacion"] = payload["fecha_creacion"]
        conn = get_db()
        columns = ", ".join(payload.keys())
        placeholders = ", ".join(["?"] * len(payload))
        cursor = conn.execute(
            f"INSERT INTO solutions ({columns}) VALUES ({placeholders})",
            list(payload.values()),
        )
        conn.commit()
        solution = row_to_dict(conn.execute("SELECT * FROM solutions WHERE id = ?", (cursor.lastrowid,)).fetchone())
        ensure_assessments(conn, solution)
        conn.close()
        flash("Solucion creada. Ya preparamos el diagnostico inicial.", "success")
        return redirect(url_for("diagnostico", solution_id=cursor.lastrowid))
    return render_template("nueva_solucion.html")


@app.route("/soluciones/<int:solution_id>/diagnostico")
def diagnostico(solution_id):
    conn = get_db()
    solution = row_to_dict(conn.execute("SELECT * FROM solutions WHERE id = ?", (solution_id,)).fetchone())
    if not solution:
        conn.close()
        return redirect(url_for("dashboard"))
    requirements = load_requirements(REQUIREMENTS_PATH)
    chapters = applicable_chapters(requirements, solution)
    assessments = assessments_for_solution(conn, solution)
    recs = top_recommendations(assessments)
    conn.close()
    return render_template("diagnostico.html", solution=solution, chapters=chapters, recommendations=recs)


@app.route("/soluciones/<int:solution_id>/plan", methods=["GET", "POST"])
def plan(solution_id):
    conn = get_db()
    solution = row_to_dict(conn.execute("SELECT * FROM solutions WHERE id = ?", (solution_id,)).fetchone())
    if not solution:
        conn.close()
        return redirect(url_for("dashboard"))
    if request.method == "POST":
        assessment_id = request.form.get("assessment_id")
        conn.execute(
            """
            UPDATE assessments
            SET estado = ?, evidencia = ?, observacion = ?, responsable = ?,
                fecha_compromiso = ?, fecha_actualizacion = ?
            WHERE id = ? AND solution_id = ?
            """,
            (
                request.form.get("estado", "Pendiente"),
                request.form.get("evidencia", "").strip(),
                request.form.get("observacion", "").strip(),
                request.form.get("responsable", "").strip(),
                request.form.get("fecha_compromiso", "").strip(),
                datetime.now().isoformat(timespec="seconds"),
                assessment_id,
                solution_id,
            ),
        )
        conn.execute(
            "UPDATE solutions SET fecha_actualizacion = ? WHERE id = ?",
            (datetime.now().isoformat(timespec="seconds"), solution_id),
        )
        conn.commit()
        flash("Evidencia actualizada.", "success")
        return redirect(url_for("plan", solution_id=solution_id))
    assessments = assessments_for_solution(conn, solution)
    grouped = {}
    for item in assessments:
        grouped.setdefault(item["etapa"], []).append(item)
    chapter_progress = progress_by_chapter(assessments)
    reading = executive_reading(chapter_progress)
    conn.close()
    return render_template(
        "plan.html",
        solution=solution,
        grouped=grouped,
        chapter_progress=chapter_progress,
        reading=reading,
    )


@app.route("/soluciones/<int:solution_id>/reporte")
def reporte(solution_id):
    conn = get_db()
    solution = row_to_dict(conn.execute("SELECT * FROM solutions WHERE id = ?", (solution_id,)).fetchone())
    if not solution:
        conn.close()
        return redirect(url_for("dashboard"))
    assessments = assessments_for_solution(conn, solution)
    chapter_progress = progress_by_chapter(assessments)
    recs = top_recommendations(assessments, limit=5)
    generated_at = datetime.now().strftime("%d/%m/%Y %H:%M")
    conn.close()
    return render_template(
        "reporte.html",
        solution=solution,
        assessments=assessments,
        chapter_progress=chapter_progress,
        recommendations=recs,
        generated_at=generated_at,
        reading=executive_reading(chapter_progress),
    )


@app.route("/soluciones/<int:solution_id>/reporte.csv")
def reporte_csv(solution_id):
    conn = get_db()
    solution = row_to_dict(conn.execute("SELECT * FROM solutions WHERE id = ?", (solution_id,)).fetchone())
    if not solution:
        conn.close()
        return redirect(url_for("dashboard"))
    assessments = assessments_for_solution(conn, solution)
    conn.close()
    csv_data = build_csv(solution, assessments)
    filename = f"reporte-{solution['nombre'].lower().replace(' ', '-')}.csv"
    return Response(
        csv_data,
        mimetype="text/csv",
        headers={"Content-Disposition": f"attachment; filename={filename}"},
    )


if __name__ == "__main__":
    Path("exports").mkdir(exist_ok=True)
    app.run(debug=True)

