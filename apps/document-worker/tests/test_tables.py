import docx
from conftest import FIXTURES
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH

from document_worker.model import TableLayout
from document_worker.reading.tables import side, table_layout, with_alignment


def test_on_which_side_of_a_cell_its_text_is():
    assert side(20, 21, 60) == "center"
    assert side(5, 40, 60) == "left"
    assert side(40, 5, 60) == "right"
    # Text that fills its cell could be either.
    assert side(4, 4, 60) is None


def test_a_column_is_as_most_of_its_cells_are():
    rows = [["Name", "Points"], ["An", "7"], ["Bình", ""]]
    sides = [["center", "center"], ["left", "center"], ["left", None]]
    assert table_layout(rows, sides, "left") == TableLayout(
        words=["name", "points", "an", "7", "bình"], align=None, columns=["left", "center"]
    )


def test_a_table_in_a_text_says_how_it_is_shown():
    shown = [TableLayout(words=["a", "b", "1"], align="center", columns=["center", "left"])]
    table = "| a | b |\n| 1 |  |"
    assert with_alignment(f"Look:\n{table}\nWhy?", shown) == (
        f"Look:\n| :---: |\n{table}\n| :---: | --- |\nWhy?"
    )
    # Another table, and one at the left with text at the left, stay as they are.
    assert with_alignment("| c | d |", shown) == "| c | d |"
    assert with_alignment(table, [TableLayout(words=["a", "b", "1"], columns=["left", "left"])]) == table


def test_a_table_of_a_pdf_is_shown_as_printed(read):
    (table,) = read("pdf", FIXTURES / "figures.pdf").tables
    assert table.align == "center"
    assert table.columns == ["center", "center", "center"]


def test_a_table_of_a_word_file_is_shown_as_written(read, tmp_path):
    written = docx.Document()
    table = written.add_table(rows=2, cols=2)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    for row, texts in zip(table.rows, (("x", "1"), ("y", "2")), strict=True):
        for cell, text in zip(row.cells, texts, strict=True):
            cell.text = text
        row.cells[1].paragraphs[0].alignment = WD_ALIGN_PARAGRAPH.CENTER
    path = tmp_path / "table.docx"
    written.save(str(path))
    (shown,) = read("docx", path).tables
    assert shown.align == "center"
    assert shown.columns == ["left", "center"]
