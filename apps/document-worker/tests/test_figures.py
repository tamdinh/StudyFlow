import numpy as np
from conftest import FIXTURES

from document_worker.model import PictureLayout
from document_worker.reading.columns import Word
from document_worker.reading.figures import gather, layout, uncut


def word(text: str, left: float, top: float) -> Word:
    return Word(text, left, top, left + len(text) * 5, top + 10)


def together(*_: object) -> bool:
    return True


SMALL, LARGE = (60.0, 140.0, 120.0, 180.0), (200.0, 100.0, 400.0, 180.0)


def test_figures_side_by_side_stay_so_with_their_captions():
    words = [word("Figure", 70, 190), word("1", 103, 190), word("Hình", 270, 190), word("2", 293, 190)]
    assert gather([LARGE, SMALL], words, together) == [(60, 100, 400, 200)]


def test_figures_that_are_not_one_stay_apart():
    # Text between them.
    assert len(gather([SMALL, LARGE], [word("and", 150, 150)], together)) == 2
    # Two options, each with its letter below.
    letters = [word("(A)", 80, 185), word("(B)", 290, 185)]
    assert len(gather([SMALL, LARGE], letters, together)) == 2
    # One below the other, or in another column.
    assert len(gather([SMALL, (60, 200, 120, 240)], [], together)) == 2
    assert len(gather([SMALL, LARGE], [], lambda a, b: False)) == 2
    # A sentence is not a caption.
    sentence = [word("Figure", 60, 185), word("1", 93, 185), word("shows", 101, 185)]
    assert gather([SMALL], sentence, together) == [SMALL]


def test_names_below_figures_in_a_row_belong_to_them():
    names = [word("First", 60, 185), word("tower", 88, 185), word("Second", 270, 185)]
    assert gather([SMALL, LARGE], names, together) == [(60, 100, 400, 195)]
    # A line of text or of options is not made of names.
    for line in (
        [word("Which", 70, 185), word("one?", 270, 190)],
        [word("A.", 70, 185), word("9", 83, 185), word("B.", 270, 185), word("10", 283, 185)],
    ):
        line.append(word("then", 150, 185))
        assert gather([SMALL, LARGE], line, together) == [(60, 100, 400, 180)]


def test_a_box_grows_until_nothing_is_drawn_across_its_edges():
    ink = np.zeros((100, 100), dtype=bool)
    ink[16:81, 20:81] = True
    assert uncut(ink, (20, 20, 80, 80), [], limit=10) == (19, 15, 82, 82)
    # Neither into a letter, nor without end.
    assert uncut(ink, (20, 20, 80, 80), [(30, 10, 40, 19)], limit=10)[1] == 19
    assert uncut(np.ones((100, 100), dtype=bool), (20, 20, 80, 80), [], limit=3) == (17, 17, 83, 83)


def test_how_large_and_where_a_picture_is_shown():
    text = (50.0, 450.0)
    assert layout((100, 0, 400, 50), text, 300) == PictureLayout(width=75, align="center")
    assert layout((50, 0, 150, 50), text, 300) == PictureLayout(width=25)
    assert layout((340, 0, 450, 50), text, 300) == PictureLayout(width=28, align="right")
    # A sign between words keeps its own size.
    assert layout((100, 0, 120, 20), text, 300) is None
    # A page with hardly any text says little about how wide text is.
    assert layout((50, 0, 150, 50), (50, 150), 400) == PictureLayout(width=25)


def test_a_figure_of_a_pdf_is_kept_as_printed(read):
    document = read("pdf", FIXTURES / "figures.pdf")
    texts = [line.text for line in document.pages[0].lines]
    # One picture, which has both figures and their captions.
    assert [text for text in texts if "![](" in text] == ["![](picture-1)"]
    assert not any("Figure 1" in text for text in texts)
    assert document.layouts["picture-1"].align == "center"
    assert 70 <= document.layouts["picture-1"].width <= 80
