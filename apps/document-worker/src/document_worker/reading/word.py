"""Word files (.docx): their text with numbering, formulas, tables and pictures."""

import re
import zipfile
from collections.abc import Iterator
from io import BytesIO
from pathlib import Path
from typing import Any

import docx
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.table import Table
from docx.text.paragraph import Paragraph

from ..errors import ImportFailure
from ..model import Align, Document, Line, Page, TableLayout
from ..words import tidy_tags
from .omml import to_latex
from .pictures import open_picture, save_picture
from .tables import table_layout, table_text

MAX_UNPACKED_BYTES = 200 * 1024 * 1024
UNREADABLE = "[?]"
"""Stands for a part of the file that cannot be shown, such as a formula of an old equation editor."""

_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
_M = "{http://schemas.openxmlformats.org/officeDocument/2006/math}"
_R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
_BLIP = "{http://schemas.openxmlformats.org/drawingml/2006/main}blip"
_IMAGE_DATA = "{urn:schemas-microsoft-com:vml}imagedata"


def read_word(path: Path, folder: Path) -> Document:
    try:
        with zipfile.ZipFile(path) as archive:
            if sum(entry.file_size for entry in archive.infolist()) > MAX_UNPACKED_BYTES:
                raise ImportFailure("damaged")
        document = docx.Document(str(path))
    except ImportFailure:
        raise
    except Exception as error:
        raise ImportFailure("damaged") from error
    return _Reader(document, folder).read()


class _Reader:
    def __init__(self, document: Any, folder: Path) -> None:
        self.document = document
        self.folder = folder
        self.numbering = _Numbering(document)
        self.pages = [Page(number=1, lines=[])]
        self.pictures: dict[str, str] = {}
        self.names: dict[str, str] = {}
        """The same picture can be used many times."""
        self.tables: list[TableLayout] = []

    def read(self) -> Document:
        for block in self.document.iter_inner_content():
            if isinstance(block, Table):
                rows = [
                    [" ".join(self.text(p) for p in cell.paragraphs) for cell in _cells(row)]
                    for row in block.rows
                ]
                self.add("\n".join(table_text(rows)))
                self.tables.append(_layout_of(block, rows))
            else:
                # Line breaks inside a paragraph separate lines as much as paragraphs do.
                for text in self.text(block).split("\n"):
                    self.add(text)
        # A page can end up empty, for example after a break at the very end.
        pages = [page for page in self.pages if page.lines]
        for number, page in enumerate(pages, start=1):
            page.number = number
        return Document(pages=pages or self.pages[:1], pictures=self.pictures, tables=self.tables)

    def add(self, text: str) -> None:
        if text.strip():
            self.pages[-1].lines.append(Line(text=text.strip()))

    def text(self, paragraph: Paragraph) -> str:
        label = self.numbering.label(paragraph)
        text = "".join(self.pieces(paragraph._p))
        # The same style on both sides of a border between two runs.
        text = tidy_tags(text)
        return f"{label} {text}" if label and text.strip() else text

    def pieces(self, node: Any) -> Iterator[str]:
        for child in node:
            if child.tag == f"{_W}r":
                yield self.run(child)
            elif child.tag == f"{_M}oMathPara":
                for formula in child.iter(f"{_M}oMath"):
                    if latex := to_latex(formula).strip():
                        yield f"\n$${latex}$$\n"
            elif child.tag == f"{_M}oMath":
                if latex := to_latex(child).strip():
                    yield f"${latex}$"
            elif child.tag not in (f"{_W}pPr", f"{_W}del", f"{_W}moveFrom"):
                # Links, accepted changes and content controls hold runs of their own.
                yield from self.pieces(child)

    def run(self, run: Any) -> str:
        parts: list[str] = []
        for child in run:
            if child.tag == f"{_W}t":
                parts.append(child.text or "")
            elif child.tag == f"{_W}tab":
                parts.append(" ")
            elif child.tag in (f"{_W}br", f"{_W}cr"):
                if child.get(f"{_W}type") == "page":
                    self.pages.append(Page(number=len(self.pages) + 1, lines=[]))
                else:
                    parts.append("\n")
            elif child.tag == f"{_W}lastRenderedPageBreak":
                # Where Word itself began a new page when it last saved the file.
                self.pages.append(Page(number=len(self.pages) + 1, lines=[]))
            elif child.tag == f"{_W}noBreakHyphen":
                parts.append("-")
            else:
                parts.extend(self.graphics(child))
        text = "".join(parts)
        if not text.strip() or text.startswith("!["):
            return text
        opened = "".join(f"<{style}>" for style in _styles(run))
        closed = "".join(f"</{style}>" for style in reversed(_styles(run)))
        # A line break ends every style, and they begin again after it.
        return "\n".join(f"{opened}{line}{closed}" if line.strip() else line for line in text.split("\n"))

    def graphics(self, node: Any) -> Iterator[str]:
        relations = [
            *(blip.get(f"{_R}embed") for blip in node.iter(_BLIP)),
            *(data.get(f"{_R}id") for data in node.iter(_IMAGE_DATA)),
        ]
        for relation in relations:
            name = self.picture(relation) if relation else None
            yield f"![]({name})" if name else UNREADABLE

    def picture(self, relation: str) -> str | None:
        if relation in self.names:
            return self.names[relation]
        try:
            original = self.folder / "original-picture"
            original.write_bytes(BytesIO(self.document.part.related_parts[relation].blob).read())
            image = open_picture(original)
        except Exception:
            # Most often a drawing in a Windows format that no browser shows.
            return None
        name = f"picture-{len(self.pictures) + 1}"
        self.pictures[name] = save_picture(image, self.folder, name, photo=False)
        self.names[relation] = name
        return name


_SIDES: dict[object, Align] = {
    WD_ALIGN_PARAGRAPH.CENTER: "center",
    WD_ALIGN_PARAGRAPH.RIGHT: "right",
}


def _layout_of(table: Table, rows: list[list[str]]) -> TableLayout:
    sides: list[list[Align | None]] = []
    for row in table.rows:
        sides.append([])
        for cell in _cells(row):
            written = next((p for p in cell.paragraphs if p.text.strip()), None)
            if written is None:
                sides[-1].append(None)
                continue
            # The paragraph's own setting, or else that of its style.
            chosen = written.alignment
            if chosen is None and written.style is not None:
                chosen = written.style.paragraph_format.alignment
            sides[-1].append(_SIDES.get(chosen, "left"))
    places: dict[object, Align] = {WD_TABLE_ALIGNMENT.CENTER: "center", WD_TABLE_ALIGNMENT.RIGHT: "right"}
    return table_layout(rows, sides, places.get(table.alignment))


def _cells(row: Any) -> list[Any]:
    """python-docx gives a merged cell once for each column that it covers."""
    cells: list[Any] = []
    for cell in row.cells:
        if not cells or cells[-1]._tc is not cell._tc:
            cells.append(cell)
    return cells


def _styles(run: Any) -> list[str]:
    """In the order in which their tags are opened."""
    properties = run.find(f"{_W}rPr")
    if properties is None:
        return []

    def value(name: str) -> str | None:
        found = properties.find(f"{_W}{name}")
        return None if found is None else str(found.get(f"{_W}val", ""))

    styles = [
        tag for name, tag in (("b", "b"), ("i", "i")) if value(name) not in (None, "0", "false", "none")
    ]
    raised = {"superscript": "sup", "subscript": "sub"}.get(value("vertAlign") or "")
    color = value("color") or ""
    is_red = re.fullmatch(r"(?i)[c-f][0-9a-f][0-4][0-9a-f][0-4][0-9a-f]", color) is not None
    if raised:
        styles.append(raised)
    elif is_red or value("highlight") not in (None, "none", "white"):
        styles.append("mark")
    elif value("u") not in (None, "none"):
        styles.append("u")
    return styles


class _Numbering:
    """
    The labels that Word writes itself, such as "Câu 1." or "A.". They are not part of a paragraph's
    text, and in many exams they are the only thing that marks a question or an option.
    """

    def __init__(self, document: Any) -> None:
        self.counters: dict[str, dict[int, int]] = {}
        self.levels: dict[str, dict[int, Any]] = {}
        self.lists: dict[str, str] = {}
        """Which definition a list uses. Lists that share one also share its counters."""
        self.restarted: set[str] = set()
        self.starts: dict[str, dict[int, int]] = {}
        try:
            root = document.part.numbering_part.element
        except (KeyError, NotImplementedError):
            return
        for definition in root.findall(f"{_W}abstractNum"):
            self.levels[definition.get(f"{_W}abstractNumId")] = {
                int(level.get(f"{_W}ilvl")): level for level in definition.findall(f"{_W}lvl")
            }
        for number in root.findall(f"{_W}num"):
            number_id = number.get(f"{_W}numId")
            self.lists[number_id] = number.find(f"{_W}abstractNumId").get(f"{_W}val")
            for override in number.findall(f"{_W}lvlOverride"):
                start = override.find(f"{_W}startOverride")
                if start is not None:
                    level = int(override.get(f"{_W}ilvl"))
                    self.starts.setdefault(number_id, {})[level] = int(start.get(f"{_W}val"))

    def label(self, paragraph: Paragraph) -> str:
        properties = _numbering_properties(paragraph)
        if properties is None:
            return ""
        number_id, level = properties
        definition = self.lists.get(number_id)
        levels = self.levels.get(definition or "", {})
        if definition is None or level not in levels:
            return ""
        counters = self.counters.setdefault(definition, {})
        if number_id in self.starts and number_id not in self.restarted:
            self.restarted.add(number_id)
            for changed, start in self.starts[number_id].items():
                counters[changed] = start - 1
        first = self._start(levels[level])
        counters[level] = counters.get(level, first - 1) + 1
        for deeper in [other for other in counters if other > level]:
            del counters[deeper]
        pattern = _value(levels[level], "lvlText") or ""
        if _value(levels[level], "numFmt") in ("bullet", "none"):
            return ""

        def number(match: re.Match[str]) -> str:
            other = int(match[1]) - 1
            if other not in levels:
                return ""
            count = counters.get(other, self._start(levels[other]))
            return _format(count, _value(levels[other], "numFmt") or "decimal")

        return re.sub(r"%(\d)", number, pattern).strip()

    @staticmethod
    def _start(level: Any) -> int:
        return int(_value(level, "start") or 1)


def _value(node: Any, name: str) -> str | None:
    found = node.find(f"{_W}{name}")
    return None if found is None else found.get(f"{_W}val")


def _numbering_properties(paragraph: Paragraph) -> tuple[str, int] | None:
    """The paragraph's own, or that of its style."""
    sources = [paragraph._p.pPr]
    style = paragraph.style
    while style is not None and len(sources) < 10:
        sources.append(style.element.find(f"{_W}pPr"))
        style = style.base_style
    for source in sources:
        found = None if source is None else source.find(f"{_W}numPr")
        if found is not None and (number_id := _value(found, "numId")) is not None:
            return None if number_id == "0" else (number_id, int(_value(found, "ilvl") or 0))
    return None


def _format(count: int, kind: str) -> str:
    if kind in ("upperLetter", "lowerLetter"):
        letter = chr(ord("A") + (count - 1) % 26) * ((count - 1) // 26 + 1)
        return letter if kind == "upperLetter" else letter.lower()
    if kind in ("upperRoman", "lowerRoman"):
        roman = ""
        for value, digits in [(10, "X"), (9, "IX"), (5, "V"), (4, "IV"), (1, "I")]:
            while count >= value:
                roman += digits
                count -= value
        return roman if kind == "upperRoman" else roman.lower()
    return f"{count:02}" if kind == "decimalZero" else str(count)
