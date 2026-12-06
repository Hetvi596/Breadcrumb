import os
import tempfile
from pathlib import Path

os.environ["BREADCRUMB_SKIP_DOTENV"] = "1"  # tests never pick up a developer's real API keys
_TMP = Path(tempfile.mkdtemp(prefix="bc-test-"))
os.environ["BREADCRUMB_DATA_DIR"] = str(_TMP)
os.environ["BREADCRUMB_DATABASE_URL"] = f"sqlite:///{(_TMP / 'test.db').as_posix()}"
os.environ["BREADCRUMB_API_TOKEN"] = "test-token"
for var in ("ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY", "OLLAMA_MODEL"):
    os.environ.pop(var, None)

DEMO = Path(__file__).resolve().parents[2] / "demo" / "shop-api"
