#!/usr/bin/env python3
"""Compare direct URLconf API paths with the literal OpenAPI paths mapping."""

from __future__ import annotations

import ast
import re
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[4]
URLS_FILE = ROOT / "config" / "urls.py"
SCHEMA_FILE = ROOT / "config" / "api_schema.py"
CONVERTER = re.compile(r"<(?:(?:[A-Za-z_]\w*):)?([A-Za-z_]\w*)>")
NAMED_REGEX_GROUP = re.compile(r"\(\?P<([A-Za-z_]\w*)>[^)]+\)")


def imported_names(tree: ast.Module) -> dict[str, str]:
    result = {}
    for node in tree.body:
        if isinstance(node, ast.ImportFrom) and node.module == "django.urls":
            for alias in node.names:
                result[alias.asname or alias.name] = alias.name
    return result


def route_calls(tree: ast.Module):
    aliases = imported_names(tree)
    route_functions = {alias for alias, original in aliases.items() if original in {"path", "re_path"}}
    route_functions.update({"path", "re_path"})
    for node in tree.body:
        if not isinstance(node, (ast.Assign, ast.AnnAssign)):
            continue
        value = node.value
        if not isinstance(value, (ast.List, ast.Tuple)):
            continue
        for item in value.elts:
            if not isinstance(item, ast.Call) or len(item.args) < 2:
                continue
            if not isinstance(item.func, ast.Name) or item.func.id not in route_functions:
                continue
            route_node = item.args[0]
            if isinstance(route_node, ast.Constant) and isinstance(route_node.value, str):
                yield item.func.id, route_node.value


def normalize_route(kind: str, route: str) -> str:
    if kind == "re_path":
        route = route.removeprefix("^").removesuffix("$")
        route = NAMED_REGEX_GROUP.sub(r"{\1}", route)
        route = route.replace(r"\/", "/")
    else:
        route = CONVERTER.sub(r"{\1}", route)
    return "/" + route.lstrip("/")


def routed_paths(tree: ast.Module) -> set[str]:
    return {
        normalize_route(kind, route)
        for kind, route in route_calls(tree)
        if route.lstrip("^").startswith("api/")
    }


def schema_paths(tree: ast.Module) -> set[str]:
    for node in tree.body:
        targets = node.targets if isinstance(node, ast.Assign) else [node.target] if isinstance(node, ast.AnnAssign) else []
        if not any(isinstance(target, ast.Name) and target.id == "OPENAPI_SCHEMA" for target in targets):
            continue
        value = node.value
        if not isinstance(value, ast.Dict):
            break
        for key, child in zip(value.keys, value.values):
            if isinstance(key, ast.Constant) and key.value == "paths" and isinstance(child, ast.Dict):
                return {
                    path.value
                    for path in child.keys
                    if isinstance(path, ast.Constant) and isinstance(path.value, str)
                }
    raise ValueError('Could not find literal OPENAPI_SCHEMA["paths"] mapping in config/api_schema.py')


def main() -> int:
    try:
        urls = ast.parse(URLS_FILE.read_text(encoding="utf-8"), filename=str(URLS_FILE))
        schema = ast.parse(SCHEMA_FILE.read_text(encoding="utf-8"), filename=str(SCHEMA_FILE))
        routes = routed_paths(urls)
        contract = schema_paths(schema)
    except (OSError, SyntaxError, ValueError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 2

    route_only = sorted(routes - contract)
    schema_only = sorted(contract - routes)
    for path in route_only:
        print(f"ROUTE_ONLY {path} — routed in config/urls.py, absent from config/api_schema.py")
    for path in schema_only:
        print(f"SCHEMA_ONLY {path} — present in config/api_schema.py, absent from direct routes in config/urls.py")
    if not route_only and not schema_only:
        print(f"No path drift found ({len(routes)} routed API paths, {len(contract)} schema paths).")
    else:
        print(f"Path drift: {len(route_only)} route-only, {len(schema_only)} schema-only.")
    return 1 if route_only or schema_only else 0


if __name__ == "__main__":
    raise SystemExit(main())
