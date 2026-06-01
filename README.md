# Asistente del Modelo de Soluciones

MVP web minimalista para guiar a duenos de producto, referentes funcionales y stakeholders en la aplicacion practica de los Modelos de Soluciones.

La herramienta sigue el flujo:

```text
Preguntar -> Interpretar -> Guiar -> Evidenciar -> Reportar
```

## Que incluye

- Dashboard de soluciones.
- Alta guiada de solucion por pasos.
- Diagnostico inicial de capitulos aplicables.
- Motor de aplicabilidad basado en `data/modelo_requisitos.json`.
- Plan de trabajo por etapa y capitulo.
- Registro de estado, evidencia, responsable, observacion y fecha compromiso.
- Reporte ejecutivo HTML.
- Exportacion CSV basica.
- Datos demo para validar el flujo inicial.

## Estructura

```text
app.py
config.py
requirements.txt
data/modelo_requisitos.json
database/soluciones.db
services/
templates/
static/
exports/
```

## Ejecutar

Requiere Python 3.11+.

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python app.py
```

Luego abrir:

```text
http://127.0.0.1:5000
```

## Nota

El contenido de requisitos esta separado del codigo. Para agregar o ajustar reglas, editar `data/modelo_requisitos.json` y mantener el campo `aplica_si` con nombres de campos de la solucion o reglas `stage:Etapa`.

