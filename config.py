from pathlib import Path


BASE_DIR = Path(__file__).resolve().parent
DATABASE_PATH = BASE_DIR / "database" / "soluciones.db"
REQUIREMENTS_PATH = BASE_DIR / "data" / "modelo_requisitos.json"
SECRET_KEY = "dev-asistente-modelo-soluciones"

