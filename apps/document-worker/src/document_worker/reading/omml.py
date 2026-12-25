"""Formulas of Word's equation editor (OMML) as LaTeX. Covers what school mathematics needs."""

from typing import Any

_M = "{http://schemas.openxmlformats.org/officeDocument/2006/math}"

SYMBOLS = {
    "×": r"\times ", "÷": r"\div ", "·": r"\cdot ", "±": r"\pm ", "≤": r"\le ", "≥": r"\ge ",
    "≠": r"\ne ", "≈": r"\approx ", "∞": r"\infty ", "∈": r"\in ", "∉": r"\notin ",
    "⊂": r"\subset ", "∪": r"\cup ", "∩": r"\cap ", "∅": r"\varnothing ", "→": r"\to ",
    "⇒": r"\Rightarrow ", "⇔": r"\Leftrightarrow ", "∀": r"\forall ", "∃": r"\exists ",
    "∠": r"\angle ", "⊥": r"\perp ", "∥": r"\parallel ", "°": r"^{\circ}", "△": r"\triangle ",
    "Δ": r"\Delta ", "π": r"\pi ", "α": r"\alpha ", "β": r"\beta ", "γ": r"\gamma ",
    "δ": r"\delta ", "λ": r"\lambda ", "μ": r"\mu ", "ω": r"\omega ", "φ": r"\varphi ",
    "θ": r"\theta ", "ρ": r"\rho ", "σ": r"\sigma ", "Ω": r"\Omega ", "∑": r"\sum ",
    "∫": r"\int ", "∏": r"\prod ", "−": "-", "%": r"\%", "{": r"\{", "}": r"\}", "#": r"\#",
    "&": r"\&", "\\": r"\backslash ", "$": r"\$", "_": r"\_",
}  # fmt: skip
_accents = {
    "\u0302": "widehat", "\u0304": "bar", "\u0305": "overline", "\u20d7": "vec", "\u0303": "tilde",
    "\u0307": "dot",
}  # fmt: skip
_functions = {"sin", "cos", "tan", "cot", "log", "ln", "lim", "max", "min"}


def _name(node: Any) -> str:
    return str(node.tag).removeprefix(_M) if str(node.tag).startswith(_M) else ""


def _property(node: Any, name: str, default: str) -> str:
    """The value of a setting such as the kind of bracket. An empty value is a value."""
    found = node.find(f"{_M}{_name(node)}Pr/{_M}{name}")
    return default if found is None else str(found.get(f"{_M}val", default))


def _bracket(character: str) -> str:
    escaped = {"{": r"\{", "}": r"\}", "": ".", "‖": r"\|", "⟨": r"\langle", "⟩": r"\rangle"}
    return escaped.get(character, character)


def _text(node: Any) -> str:
    raw = "".join(child.text or "" for child in node.iter(f"{_M}t"))
    return "".join(SYMBOLS.get(character, character) for character in raw)


def to_latex(node: Any) -> str:
    """One formula, or a part of one."""

    def part(name: str) -> str:
        child = node.find(f"{_M}{name}")
        return "" if child is None else inner(child)

    def inner(parent: Any) -> str:
        return "".join(to_latex(child) for child in parent)

    kind = _name(node)
    if kind == "r":
        return _text(node)
    if kind == "f":
        return rf"\frac{{{part('num')}}}{{{part('den')}}}"
    if kind == "sSup":
        return f"{{{part('e')}}}^{{{part('sup')}}}"
    if kind == "sSub":
        return f"{{{part('e')}}}_{{{part('sub')}}}"
    if kind == "sSubSup":
        return f"{{{part('e')}}}_{{{part('sub')}}}^{{{part('sup')}}}"
    if kind == "rad":
        degree = part("deg")
        return rf"\sqrt{f'[{degree}]' if degree else ''}{{{part('e')}}}"
    if kind == "nary":
        sign = SYMBOLS.get(_property(node, "chr", "∫"), r"\int ").strip()
        below, above = part("sub"), part("sup")
        limits = (f"_{{{below}}}" if below else "") + (f"^{{{above}}}" if above else "")
        return f"{sign}{limits} {part('e')}"
    if kind == "d":
        items = [inner(child) for child in node.findall(f"{_M}e")]
        begin, end = _property(node, "begChr", "("), _property(node, "endChr", ")")
        separator = _property(node, "sepChr", "|")
        return rf"\left{_bracket(begin)} {separator.join(items)} \right{_bracket(end)}"
    if kind == "func":
        name = part("fName")
        return f"{chr(92) + name if name in _functions else name} {part('e')}"
    if kind == "groupChr":
        # A brace unless said otherwise, and then under its formula.
        mark = _property(node, "chr", "⏟")
        if mark in ("⏞", "⏟"):
            return rf"\{'over' if mark == '⏞' else 'under'}brace{{{part('e')}}}"
        return part("e")
    if kind == "limLow":
        return f"{part('e')}_{{{part('lim')}}}"
    if kind == "limUpp":
        return f"{part('e')}^{{{part('lim')}}}"
    if kind == "acc":
        return rf"\{_accents.get(_property(node, 'chr', chr(0x302)), 'widehat')}{{{part('e')}}}"
    if kind == "bar":
        line = "overline" if _property(node, "pos", "bot") == "top" else "underline"
        return rf"\{line}{{{part('e')}}}"
    if kind == "eqArr":
        rows = [inner(child) for child in node.findall(f"{_M}e")]
        return rf"\begin{{aligned}}{r' \\ '.join(rows)}\end{{aligned}}"
    if kind == "m":
        lines = [
            " & ".join(inner(cell) for cell in row.findall(f"{_M}e")) for row in node.findall(f"{_M}mr")
        ]
        return rf"\begin{{matrix}}{r' \\ '.join(lines)}\end{{matrix}}"
    # Settings, such as `fPr`, say nothing by themselves.
    if kind.endswith("Pr"):
        return ""
    return inner(node)
