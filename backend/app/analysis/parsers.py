"""Source parsers. Python uses the standard `ast` module; JavaScript and TypeScript use Tree-sitter.

Each parser returns a ParsedFile with symbols, imports, raw call sites and field references.
Call sites are resolved to graph nodes later, in graph.py, once every file is known."""
from __future__ import annotations

import ast
import re
from dataclasses import dataclass, field
from pathlib import Path


@dataclass
class Symbol:
    node_id: str
    name: str
    kind: str
    line_start: int
    line_end: int
    meta: dict = field(default_factory=dict)


@dataclass
class CallSite:
    caller: str  # node id of the enclosing function/method/module
    callee_name: str  # simple name being called (e.g. "add")
    receiver: str | None  # e.g. "self.repo", "reports", None
    line: int


@dataclass
class FieldRef:
    owner: str  # enclosing node id
    name: str
    line: int
    how: str  # attribute | dict_key | sql | annotation


@dataclass
class ParsedFile:
    path: str
    language: str
    lines: int
    symbols: list[Symbol] = field(default_factory=list)
    imports: list[dict] = field(default_factory=list)  # {module, names:[(name, alias)], alias, line}
    calls: list[CallSite] = field(default_factory=list)
    fields: list[FieldRef] = field(default_factory=list)
    error: str | None = None


# ----------------------------------------------------------------------------- Python

class _PyVisitor(ast.NodeVisitor):
    def __init__(self, pf: ParsedFile) -> None:
        self.pf = pf
        self.stack: list[str] = []  # qualified names
        self.module_id = pf.path

    def _owner(self) -> str:
        return f"{self.pf.path}::{'.'.join(self.stack)}" if self.stack else self.module_id

    def visit_Import(self, node: ast.Import) -> None:
        for a in node.names:
            self.pf.imports.append({"module": a.name, "names": [], "alias": a.asname or a.name.split(".")[0], "line": node.lineno, "level": 0})

    def visit_ImportFrom(self, node: ast.ImportFrom) -> None:
        self.pf.imports.append({"module": node.module or "", "names": [(a.name, a.asname or a.name) for a in node.names], "alias": None, "line": node.lineno, "level": node.level})

    def visit_ClassDef(self, node: ast.ClassDef) -> None:
        self.stack.append(node.name)
        bases = [ast.unparse(b) for b in node.bases]
        decos = [ast.unparse(d) for d in node.decorator_list]
        fields = []
        for stmt in node.body:
            if isinstance(stmt, ast.AnnAssign) and isinstance(stmt.target, ast.Name):
                fields.append(stmt.target.id)
                self.pf.fields.append(FieldRef(self._owner(), stmt.target.id, stmt.lineno, "annotation"))
        self.pf.symbols.append(Symbol(self._owner(), node.name, "class", node.lineno, node.end_lineno or node.lineno,
                                      {"bases": bases, "decorators": decos, "fields": fields, "dataclass": any("dataclass" in d for d in decos)}))
        self.generic_visit(node)
        self.stack.pop()

    def _func(self, node: ast.FunctionDef | ast.AsyncFunctionDef) -> None:
        kind = "method" if self.stack and self.pf.symbols and any(s.kind == "class" and s.node_id == self._owner() for s in self.pf.symbols) else "function"
        self.stack.append(node.name)
        params = [a.arg for a in node.args.args if a.arg not in ("self", "cls")]
        self.pf.symbols.append(Symbol(self._owner(), node.name, kind, node.lineno, node.end_lineno or node.lineno, {"params": params}))
        self.generic_visit(node)
        self.stack.pop()

    visit_FunctionDef = _func
    visit_AsyncFunctionDef = _func

    def visit_Call(self, node: ast.Call) -> None:
        f = node.func
        if isinstance(f, ast.Name):
            self.pf.calls.append(CallSite(self._owner(), f.id, None, node.lineno))
        elif isinstance(f, ast.Attribute):
            try:
                recv = ast.unparse(f.value)
            except Exception:  # pragma: no cover
                recv = None
            self.pf.calls.append(CallSite(self._owner(), f.attr, recv, node.lineno))
        self.generic_visit(node)

    def visit_Attribute(self, node: ast.Attribute) -> None:
        if isinstance(node.ctx, (ast.Load, ast.Store)):
            self.pf.fields.append(FieldRef(self._owner(), node.attr, node.lineno, "attribute"))
        self.generic_visit(node)

    def visit_keyword(self, node: ast.keyword) -> None:
        if node.arg:
            self.pf.fields.append(FieldRef(self._owner(), node.arg, getattr(node, "lineno", 0) or 0, "keyword"))
        self.generic_visit(node)

    def visit_Constant(self, node: ast.Constant) -> None:
        if isinstance(node.value, str):
            s = node.value
            if re.fullmatch(r"[a-z_][a-z0-9_]{1,40}", s):
                self.pf.fields.append(FieldRef(self._owner(), s, node.lineno, "dict_key"))
            elif re.search(r"\b(select|insert|update|create table)\b", s, re.I):
                for name in set(re.findall(r"\b([a-z_][a-z0-9_]{1,40})\b", s)):
                    self.pf.fields.append(FieldRef(self._owner(), name, node.lineno, "sql"))


def parse_python(path: str, text: str) -> ParsedFile:
    pf = ParsedFile(path=path, language="python", lines=text.count("\n") + 1)
    try:
        tree = ast.parse(text)
    except SyntaxError as exc:
        pf.error = f"SyntaxError: {exc.msg} (line {exc.lineno})"
        return pf
    pf.symbols.append(Symbol(path, Path(path).stem, "module", 1, pf.lines))
    _PyVisitor(pf).visit(tree)
    return pf


# ----------------------------------------------------------------------------- JavaScript / TypeScript

_TS_LANGS: dict[str, object] = {}


def _ts_language():
    if "js" not in _TS_LANGS:
        import tree_sitter_javascript as tsjs
        from tree_sitter import Language
        _TS_LANGS["js"] = Language(tsjs.language())
    return _TS_LANGS["js"]


def parse_javascript(path: str, text: str) -> ParsedFile:
    """Tree-sitter JavaScript grammar. TypeScript files are parsed with the same grammar after
    stripping type annotations is not attempted; files that fail are reported, not guessed."""
    from tree_sitter import Parser

    lang_name = "typescript" if path.endswith((".ts", ".tsx")) else "javascript"
    pf = ParsedFile(path=path, language=lang_name, lines=text.count("\n") + 1)
    pf.symbols.append(Symbol(path, Path(path).stem, "module", 1, pf.lines))
    try:
        parser = Parser(_ts_language())
        tree = parser.parse(text.encode("utf-8"))
    except Exception as exc:  # pragma: no cover - grammar load issues
        pf.error = f"parser unavailable: {exc}"
        return pf
    src = text.encode("utf-8")

    def txt(n) -> str:
        return src[n.start_byte:n.end_byte].decode("utf-8", "replace")

    def walk(node, owner: str, cls: str | None) -> None:
        t = node.type
        if t == "import_statement":
            srcnode = node.child_by_field_name("source")
            names = []
            for c in node.children:
                if c.type == "import_clause":
                    for ident in _iter(c):
                        if ident.type == "identifier":
                            names.append((txt(ident), txt(ident)))
            if srcnode is not None:
                pf.imports.append({"module": txt(srcnode).strip("'\""), "names": names, "alias": None, "line": node.start_point[0] + 1, "level": 0})
        elif t in ("function_declaration", "generator_function_declaration"):
            name_node = node.child_by_field_name("name")
            if name_node is not None:
                nid = f"{path}::{txt(name_node)}"
                pf.symbols.append(Symbol(nid, txt(name_node), "function", node.start_point[0] + 1, node.end_point[0] + 1))
                for c in node.children:
                    walk(c, nid, cls)
                return
        elif t == "class_declaration":
            name_node = node.child_by_field_name("name")
            if name_node is not None:
                cname = txt(name_node)
                nid = f"{path}::{cname}"
                pf.symbols.append(Symbol(nid, cname, "class", node.start_point[0] + 1, node.end_point[0] + 1))
                for c in node.children:
                    walk(c, nid, cname)
                return
        elif t == "method_definition" and cls:
            name_node = node.child_by_field_name("name")
            if name_node is not None:
                nid = f"{path}::{cls}.{txt(name_node)}"
                pf.symbols.append(Symbol(nid, txt(name_node), "method", node.start_point[0] + 1, node.end_point[0] + 1))
                for c in node.children:
                    walk(c, nid, cls)
                return
        elif t == "variable_declarator":
            name_node, value = node.child_by_field_name("name"), node.child_by_field_name("value")
            if name_node is not None and value is not None and value.type in ("arrow_function", "function_expression", "function"):
                nid = f"{path}::{txt(name_node)}"
                pf.symbols.append(Symbol(nid, txt(name_node), "function", node.start_point[0] + 1, node.end_point[0] + 1))
                for c in node.children:
                    walk(c, nid, cls)
                return
        elif t == "call_expression":
            fn = node.child_by_field_name("function")
            if fn is not None:
                if fn.type == "identifier":
                    if txt(fn) == "require":
                        args = node.child_by_field_name("arguments")
                        if args is not None and args.named_child_count:
                            pf.imports.append({"module": txt(args.named_children[0]).strip("'\""), "names": [], "alias": None, "line": node.start_point[0] + 1, "level": 0})
                    else:
                        pf.calls.append(CallSite(owner, txt(fn), None, node.start_point[0] + 1))
                elif fn.type == "member_expression":
                    prop = fn.child_by_field_name("property")
                    obj = fn.child_by_field_name("object")
                    if prop is not None:
                        pf.calls.append(CallSite(owner, txt(prop), txt(obj) if obj is not None else None, node.start_point[0] + 1))
        elif t == "member_expression":
            prop = node.child_by_field_name("property")
            if prop is not None:
                pf.fields.append(FieldRef(owner, txt(prop), node.start_point[0] + 1, "attribute"))
        elif t in ("property_identifier", "shorthand_property_identifier") and node.parent is not None and node.parent.type == "pair":
            pf.fields.append(FieldRef(owner, txt(node), node.start_point[0] + 1, "dict_key"))
        for c in node.children:
            walk(c, owner, cls)

    walk(tree.root_node, path, None)
    if tree.root_node.has_error:
        pf.error = "partial parse: syntax the JavaScript grammar does not support (often TypeScript types)"
    return pf


def _iter(node):
    yield node
    for c in node.children:
        yield from _iter(c)


PARSERS = {".py": parse_python, ".js": parse_javascript, ".jsx": parse_javascript, ".mjs": parse_javascript, ".ts": parse_javascript, ".tsx": parse_javascript}
SKIP_DIRS = {"node_modules", ".git", "venv", ".venv", "env", "build", "dist", "__pycache__", ".pytest_cache", ".mypy_cache", ".next", "coverage", ".tox", "target", "out"}
MAX_FILE_BYTES = 400_000
