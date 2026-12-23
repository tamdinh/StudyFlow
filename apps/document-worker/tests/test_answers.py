import pytest

from document_worker.errors import ImportFailure
from document_worker.model import Document, Line, Page
from document_worker.pipeline import add_answers


def document(*texts: str, image: str | None = None) -> Document:
    pages = [
        Page(number=number, lines=[Line(text=text)], image=image)
        for number, text in enumerate(texts, start=1)
    ]
    return Document(pages=pages, pictures={"picture-1": "picture-1.png"})


def test_the_answers_follow_the_exam():
    whole = add_answers(document("Câu 1", "Câu 2"), document("1.A ![](picture-1)", image="page-1.jpg"))
    assert [(page.number, page.is_answers) for page in whole.pages] == [(1, False), (2, False), (3, True)]
    # Its picture is in another folder, and its drawings are left out.
    assert whole.pages[2].image == "answers/page-1.jpg"
    assert whole.pages[2].lines[0].text == "1.A "
    assert list(whole.pictures) == ["picture-1"]


def test_both_files_together_have_a_limit():
    with pytest.raises(ImportFailure) as failure:
        add_answers(document(*["Câu"] * 29), document("A", "B"))
    assert failure.value.code == "tooManyPages"
