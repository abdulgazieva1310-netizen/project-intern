#!/usr/bin/env python3
"""List directly routed DRF views without a recognizable local permission declaration."""

from __future__ import annotations

import ast
import sys
from dataclasses import dataclass
from pathlib import Path


ROOT = Path(__file__).resolve().parents[4]
URLS_FILE = ROOT / "config" / "urls.py"
SOURCE_DIRS = (ROOT / "config", ROOT / "domain")
DRF_VIEW_BASES = {
    "APIView",
    "GenericAPIView",
    "ViewSet",
    "GenericViewSet",
    "ModelViewSet",
    "ReadOnlyModelViewSet",
}


@dataclass(frozen=True)
class ViewInfo:
    module: str
    name: str
    is_drf: bool
    has_explicit_permission: bool


def dotted_name(node: ast.AST) -> str | None:
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        base = dotted_name(node.value)
        return f"{base}.{node.attr}" if base else node.attr
    if isinstance(node, ast.Call):
        return dotted_name(node.func)
    return None


def import_names(tree: ast.Module) -> dict[str, str]:
    names: dict[str, str] = {}
    for node in tree.body:
        if isinstance(node, ast.ImportFrom):
            module = node.module or ""
            for alias in node.names:
                names[alias.asname or alias.name] = f"{module}.{alias.name}".strip(".")
        elif isinstance(node, ast.Import):
            for alias in node.names:
                names[alias.asname or alias.name.split(".")[0]] = alias.name
    return names


def resolve_name(name: str | None, imports: dict[str, str]) -> str | None:
    if not name:
        return None
    head, dot, tail = name.partition(".")
    resolved = imports.get(head, head)
    return resolved + (dot + tail if dot else "")


def module_name(file: Path) -> str:
    relative = file.relative_to(ROOT).with_suffix("")
    return ".".join(relative.parts)


def explicit_permission_decorator(decorator: ast.expr, imports: dict[str, str]) -> bool:
    return resolve_name(dotted_name(decorator), imports) == "rest_framework.decorators.permission_classes"


def discover_views() -> dict[tuple[str, str], ViewInfo]:
    found: dict[tuple[str, str], ViewInfo] = {}
    for source_dir in SOURCE_DIRS:
        for file in source_dir.rglob("*.py"):
            try:
                tree = ast.parse(file.read_text(encoding="utf-8"), filename=str(file))
            except (OSError, SyntaxError) as error:
                print(f"warning: cannot parse {file.relative_to(ROOT)}: {error}", file=sys.stderr)
                continue
            imports = import_names(tree)
            module = module_name(file)
            for node in tree.body:
                if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                    decorators = [resolve_name(dotted_name(item), imports) for item in node.decorator_list]
                    is_drf = "rest_framework.decorators.api_view" in decorators
                    has_permission = any(
                        explicit_permission_decorator(item, imports) for item in node.decorator_list
                    )
                    # A module may assign a permission decorator's attribute after defining a view.
                    has_permission = has_permission or any(
                        isinstance(statement, (ast.Assign, ast.AnnAssign))
                        and any(
                            isinstance(target, ast.Attribute)
                            and target.attr == "permission_classes"
                            and dotted_name(target.value) == node.name
                            for target in (
                                statement.targets if isinstance(statement, ast.Assign) else [statement.target]
                            )
                        )
                        for statement in tree.body
                    )
                    if is_drf:
                        found[(module, node.name)] = ViewInfo(module, node.name, True, has_permission)
                elif isinstance(node, ast.ClassDef):
                    bases = {resolve_name(dotted_name(base), imports) for base in node.bases}
                    is_drf = any(
                        base == "rest_framework.views.APIView"
                        or base == "rest_framework.generics.GenericAPIView"
                        or (base and base.rsplit(".", 1)[-1] in DRF_VIEW_BASES)
                        for base in bases
                    )
                    if is_drf:
                        has_permission = any(
                            isinstance(item, ast.Assign)
                            and any(
                                isinstance(target, ast.Name) and target.id == "permission_classes"
                                for target in item.targets
                            )
                            or isinstance(item, ast.AnnAssign)
                            and isinstance(item.target, ast.Name)
                            and item.target.id == "permission_classes"
                            for item in node.body
                        )
                        found[(module, node.name)] = ViewInfo(module, node.name, True, has_permission)
    return found


def route_callback_name(node: ast.AST) -> str | None:
    # Handles `view`, `View.as_view()`, and `module.view` route callbacks.
    return dotted_name(node)


def route_view_reference(callback: ast.AST, imports: dict[str, str]) -> tuple[str, str] | None:
    name = route_callback_name(callback)
    if not name:
        return None
    if name.endswith(".as_view"):
        name = name[: -len(".as_view")]
    resolved = resolve_name(name, imports)
    if not resolved or "." not in resolved:
        return None
    return tuple(resolved.rsplit(".", 1))


def iter_routes(tree: ast.Module):
    for node in tree.body:
        if not isinstance(node, (ast.Assign, ast.AnnAssign)):
            continue
        value = node.value
        if not isinstance(value, (ast.List, ast.Tuple)):
            continue
        for item in value.elts:
            if not isinstance(item, ast.Call) or len(item.args) < 2:
                continue
            route = item.args[0]
            if not isinstance(route, ast.Constant) or not isinstance(route.value, str):
                continue
            if not route.value.startswith("api/"):
                continue
            yield route.value, item.args[1]


def main() -> int:
    try:
        urls_tree = ast.parse(URLS_FILE.read_text(encoding="utf-8"), filename=str(URLS_FILE))
    except (OSError, SyntaxError) as error:
        print(f"error: cannot parse {URLS_FILE.relative_to(ROOT)}: {error}", file=sys.stderr)
        return 2

    imports = import_names(urls_tree)
    views = discover_views()
    findings = []
    for route, callback in iter_routes(urls_tree):
        reference = route_view_reference(callback, imports)
        if reference is None:
            continue
        view = views.get(reference)
        if view and not view.has_explicit_permission:
            findings.append((route, f"{view.module}.{view.name}"))

    if findings:
        print("Routed DRF views without a recognizable view-level permission declaration:")
        for route, view in findings:
            print(f"- route=/{route} view={view}")
        print("Review each finding; this is not a correctness or IDOR verdict.")
    else:
        print("No routed DRF views without a recognizable view-level permission declaration were found.")
    print(f"Scanned direct API routes in config/urls.py; findings={len(findings)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
