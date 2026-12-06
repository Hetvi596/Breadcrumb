import io
import zipfile

import pytest

from app.analysis.graph import build_graph, discover_paths
from app.analysis.layers import classify
from app.analysis.parsers import parse_javascript, parse_python
from app.insights import _wilson
from app.sandbox import SandboxError, safe_extract_zip, safe_join
from app.tasks import fieldprop as fp

from .conftest import DEMO


@pytest.mark.parametrize("path,layer", [
    ("shop/routes.py", "api"), ("app/api/orders.py", "api"), ("shop/schemas.py", "validation"), ("svc/services.py", "business"),
    ("shop/repositories.py", "data_access"), ("shop/db.py", "data_access"), ("shop/models.py", "models"), ("shop/reports.py", "reporting"),
    ("tests/test_orders.py", "test"), ("src/order.spec.ts", "test"), ("misc/util.py", "other"),
])
def test_layer_classification(path, layer):
    assert classify(path) == layer


def test_python_parser_extracts_symbols_calls_and_fields():
    pf = parse_python("m.py", "from .x import y\nclass A:\n    total: int = 0\n    def f(self):\n        return y(self.total)\n")
    kinds = {s.kind for s in pf.symbols}
    assert {"module", "class", "method"} <= kinds
    assert any(c.callee_name == "y" for c in pf.calls)
    assert any(f.name == "total" for f in pf.fields)
    assert pf.imports[0]["level"] == 1


def test_python_parser_reports_syntax_errors():
    assert parse_python("bad.py", "def (:\n").error.startswith("SyntaxError")


def test_javascript_parser_uses_tree_sitter():
    pf = parse_javascript("a.js", "import { save } from './db';\nclass Svc { create(o) { return save(o.total); } }\nfunction main() { new Svc().create({}); }\n")
    names = {s.name for s in pf.symbols}
    assert {"Svc", "create", "main"} <= names
    assert pf.imports[0]["module"] == "./db"
    assert any(c.callee_name == "save" for c in pf.calls)


def test_demo_graph_and_data_path():
    g = build_graph(DEMO)
    calls = {(e.source, e.target) for e in g.edges if e.kind == "call"}
    assert ("shop/routes.py::App.create_order", "shop/schemas.py::validate_order_payload") in calls
    assert ("shop/services.py::OrderService.create_order", "shop/repositories.py::OrderRepository.add") in calls
    # builtin container methods must not be mistaken for project methods
    assert not any(s == "shop/schemas.py::validate_order_payload" and t.endswith("OrderRepository.get") for s, t in calls)
    assert any(e.kind == "field_flow" and e.is_data_flow for e in g.edges)
    order = next(p for p in discover_paths(g) if p["entity"] == "Order")
    assert order["layers"] == ["api", "validation", "business", "data_access", "models", "reporting"]


def test_field_template_reference_and_scopes():
    files = {p: (DEMO / p).read_text(encoding="utf-8") for p in fp.ANCHORS}
    assert fp.supported(files)
    for scope, (layers, _, _) in fp.SCOPES.items():
        changes = fp.apply_layers(files, fp.SPECS["currency"], scope, layers)
        assert set(changes) == set(fp.required_files(scope)), scope
    assert "re.fullmatch" in fp.apply_layers(files, fp.SPECS["currency"], "full", ["validation"])["shop/schemas.py"]


def test_hidden_tests_are_seeded_and_cover_layers():
    src = fp.hidden_tests(fp.SPECS["priority"], "full", 3)
    for layer in ("validation", "business", "database", "api", "reporting", "integration"):
        assert f"def test_{layer}__" in src
    assert "BREADCRUMB_SEED" in src


def test_safe_join_blocks_traversal(tmp_path):
    with pytest.raises(SandboxError):
        safe_join(tmp_path, "../outside.txt")
    with pytest.raises(SandboxError):
        safe_join(tmp_path, "C:/Windows/system.ini")
    assert safe_join(tmp_path, "a/b.txt") == (tmp_path / "a" / "b.txt").resolve()


def _zip(entries):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for name, data in entries:
            z.writestr(name, data)
    return buf.getvalue()


def test_zip_slip_is_rejected(tmp_path):
    archive = tmp_path / "evil.zip"
    archive.write_bytes(_zip([("../../evil.py", "x")]))
    with pytest.raises(SandboxError):
        safe_extract_zip(archive, tmp_path / "out")
    assert not (tmp_path / "evil.py").exists()


def test_zip_bomb_limit(tmp_path):
    archive = tmp_path / "big.zip"
    archive.write_bytes(_zip([("a.txt", "x" * 2000)]))
    with pytest.raises(SandboxError):
        safe_extract_zip(archive, tmp_path / "out", max_bytes=1000)


def test_wilson_interval():
    assert _wilson(0, 0) is None
    lo, hi = _wilson(5, 10)
    assert 0.2 < lo < 0.5 < hi < 0.8


def test_docker_installation_does_not_authorize_host_execution(monkeypatch):
    from app import sandbox
    monkeypatch.setattr(sandbox, "settings", type("Settings", (), {"docker_available": True, "allow_untrusted_execution": False})())
    assert sandbox.isolation_mode() == "process"
    assert not sandbox.can_execute(False)
    assert sandbox.can_execute(True)


def test_agent_can_submit_after_tool_budget(tmp_path):
    from app.agents.tools import ToolBox
    tb = ToolBox(workspace=tmp_path, emit=lambda *args, **kwargs: None, max_calls=1)
    assert tb.call("list_files", {})[1]
    assert not tb.call("list_files", {})[1]
    assert tb.call("submit", {"summary": "Done"})[1]
    assert tb.submitted


def test_failed_process_cannot_reuse_old_test_report(tmp_path, monkeypatch):
    from app.tasks import testrun
    from app.sandbox import ExecResult
    (tmp_path / ".breadcrumb_junit.xml").write_text('<testsuite><testcase name="test_ok"/></testsuite>')
    monkeypatch.setattr(testrun, "run_python", lambda *a, **kw: ExecResult(-1, "", "timed out", True, 1))
    result = testrun.run_suite(tmp_path, "tests")
    assert not result.all_passed
    assert not result.ran
