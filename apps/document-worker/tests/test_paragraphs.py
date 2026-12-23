"""Which lines are one paragraph, and what keeps its bold and italic."""

import docx
from conftest import FIXTURES

from document_worker.model import Document, Line, Page
from document_worker.reading.paragraphs import Row, arrange
from document_worker.rules import find_questions
from document_worker.words import cut, paragraphs


def row(text, top, *, left=50.0, right=500.0, first_word=30.0, style=()):
    return Row(text, (left, top, right, top + 10), 0, first_word, style)


def joined(rows, figures=()):
    order, wraps = arrange(rows, list(figures))
    lines = [
        Line(text=rows[i].text if rows[i] else "![](picture-1)", wraps=goes_on)
        for i, goes_on in zip(order, wraps, strict=True)
    ]
    return paragraphs(lines)


def test_a_line_that_was_full_goes_on():
    assert joined([row("The farmer keeps", 0), row("hens and goats.", 14, right=150)]) == [
        "The farmer keeps hens and goats."
    ]


def test_a_line_break_that_was_meant_stays():
    # The next word would have fitted after "square.".
    rows = [row("Look at the square.", 0, right=200), row("Each side is long, and so on to the end", 14)]
    assert len(joined(rows)) == 2
    # A translation after a full line.
    rows = [row("How many goats are there?", 0), row("Có bao nhiêu con dê?", 14, right=200)]
    assert len(joined(rows)) == 2
    rows = [row("Full line in one style", 0), row("Dòng dịch", 14, right=150, style=(True,))]
    assert len(joined(rows)) == 2
    for item in ("B. 12", "(B) 12", "2. The next question", "Câu 2: Tính", "- an item of a list"):
        assert (
            len(joined([row("A line that reaches the end of the page", 0), row(item, 14, right=150)])) == 2
        )


def test_a_sentence_that_goes_on_with_a_number():
    rows = [row("the digits 1, 2, 3, 4, 5 and", 0), row("6. Each of them is used once.", 14, right=300)]
    assert joined(rows) == ["the digits 1, 2, 3, 4, 5 and 6. Each of them is used once."]


def test_a_picture_beside_a_paragraph_comes_after_it():
    rows = [row("The picture at the side", 0, right=300), None, row("shows a garden.", 14, right=150)]
    assert joined(rows, [(320, 0, 480, 40)]) == [
        "The picture at the side shows a garden.",
        "![](picture-1)",
    ]
    # One that stands between two lines stays there.
    rows = [row("The picture below shows a very large", 0), None, row("garden.", 100, right=150)]
    assert len(joined(rows, [(50, 20, 480, 90)])) == 3


def test_parts_of_a_line_keep_their_style():
    assert cut("<b>A.</b> <i>red and</i> blue", 3) == "<i>red and</i> blue"
    assert cut("<i>one B. two</i>", 0, 3) == "<i>one</i>"
    assert cut("<i>one B. two</i>", 7) == "<i>two</i>"


def test_bold_labels_do_not_hide_questions_and_options():
    lines = [
        Line(text="<b>1.</b> Which is <i>largest</i>?"),
        Line(text="<b>A.</b> 3 <b>B.</b> <i>five</i> <b>C.</b> 4"),
        Line(text="<b>2. Which is smallest?</b>"),
        Line(text="<b>A. 3</b>"),
        Line(text="<b>B. 5</b>"),
    ]
    first, second = (
        q.data for q in find_questions(Document(pages=[Page(number=1, lines=lines)], pictures={}))
    )
    assert (first.number, first.prompt, first.options) == (
        "1",
        "Which is <i>largest</i>?",
        ["3", "<i>five</i>", "4"],
    )
    assert (second.number, second.prompt, second.options) == (
        "2",
        "<b>Which is smallest?</b>",
        ["<b>3</b>", "<b>5</b>"],
    )


def test_a_bilingual_pdf(read):
    found = [q.data for q in find_questions(read("pdf", FIXTURES / "bilingual.pdf"))]
    english, vietnamese = found[0].prompt.split("\n")
    assert english.startswith("A farmer keeps hens") and english.endswith("keep in that yard?")
    assert vietnamese.startswith("<i>Một bác nông dân") and vietnamese.endswith("bao nhiêu con dê?</i>")
    assert found[0].options == ["10", "12", "14"]
    assert (
        found[1].prompt
        == "Look at the square.\nEach side of it is <i>five centimetres</i> long.\nWhat is its perimeter?"
    )
    assert found[2].prompt.startswith("The picture at the side shows")
    assert found[2].prompt.endswith("in one word.\n![](picture-1)")
    assert found[2].prompt.count("\n") == 1


def test_bold_and_italic_of_a_word_file(read, tmp_path):
    document = docx.Document()
    paragraph = document.add_paragraph("A ")
    paragraph.add_run("very ").italic = True
    paragraph.add_run("large").italic = True
    both = paragraph.add_run(" garden")
    both.bold = both.italic = True
    paragraph.add_run(" here").italic = False
    path = tmp_path / "styles.docx"
    document.save(str(path))
    (page,) = read("docx", path).pages
    assert [line.text for line in page.lines] == ["A <i>very large</i> <b><i>garden</i></b> here"]
