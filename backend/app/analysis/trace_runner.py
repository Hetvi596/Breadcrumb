"""Executed inside a workspace subprocess: runs the repository's own tests under sys.setprofile and
writes observed caller -> callee pairs (repository code only) as JSON. Not imported by the server."""
import json
import os
import sys
from collections import Counter

ROOT = os.path.abspath(sys.argv[1])
OUT = sys.argv[2]
sys.path.insert(0, ROOT)
os.chdir(ROOT)

pairs: Counter = Counter()
current_test = ["<collect>"]
by_test: dict = {}


def _node(frame):
    raw = frame.f_code.co_filename
    if not raw or raw.startswith("<"):
        return None
    fn = os.path.abspath(raw)
    if not fn.startswith(ROOT + os.sep) or "site-packages" in fn or os.sep + "tests" + os.sep in fn or os.path.basename(fn).startswith("test_"):
        return None
    rel = os.path.relpath(fn, ROOT).replace(os.sep, "/")
    q = getattr(frame.f_code, "co_qualname", frame.f_code.co_name)
    if q == "<module>":
        return rel
    if "<" in q:
        return None
    return f"{rel}::{q}"


def _prof(frame, event, arg):
    if event != "call":
        return
    callee = _node(frame)
    if callee is None or frame.f_back is None:
        return
    caller = _node(frame.f_back)
    if caller is None or caller == callee:
        return
    pairs[(caller, callee)] += 1
    by_test.setdefault((caller, callee), current_test[0])


class _Plugin:
    def pytest_runtest_setup(self, item):
        current_test[0] = item.nodeid


import pytest  # noqa: E402

sys.setprofile(_prof)
code = pytest.main(["-q", "-p", "no:cacheprovider", ROOT], plugins=[_Plugin()])
sys.setprofile(None)
with open(OUT, "w", encoding="utf-8") as fh:
    json.dump({"exit_code": int(code), "pairs": [{"caller": c, "callee": e, "count": n, "test": by_test.get((c, e), "")} for (c, e), n in pairs.items()]}, fh)
