import pytest

from document_worker.check import verify_file_answers
from document_worker.errors import ImportFailure
from document_worker.model import Document, FoundAnswer, Line, Page
from document_worker.pipeline import add_answers, read_answers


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


def found(*texts: str) -> list[tuple[str, str]]:
    return [(each.number, each.answer) for each in read_answers(document(*texts), None, None)]


@pytest.mark.parametrize(
    "texts",
    [
        ("1.A  2.C  3.B",),
        ("ĐÁP ÁN", "Câu 1: A", "Câu 2: C", "Câu 3: B"),
        ("| Câu | 1 | 2 | 3 |\n| --- | --- | --- | --- |\n| Đáp án | A | C | B |",),
    ],
)
def test_a_file_of_answers_is_read_by_rules(texts):
    assert found(*texts) == [("1", "A"), ("2", "C"), ("3", "B")]


def test_numbers_in_one_line_and_results_of_solutions():
    assert found("1) 12   2) 3,5   3) Hà Nội") == [("1", "12"), ("2", "3,5"), ("3", "Hà Nội")]
    assert found("Câu 1.", "Ta có 6 + 6.", "Đáp số: 12") == [("1", "12")]


def test_a_file_without_answers():
    with pytest.raises(ImportFailure) as failure:
        found("Chúc các em làm bài tốt")
    assert failure.value.code == "noAnswers"


def quoted(answer: str, quote: str) -> list[tuple[FoundAnswer, str]]:
    return [(FoundAnswer(number="1", answer=answer), quote)]


def test_an_answer_that_the_file_does_not_state_is_dropped():
    file = document("Câu 1: B")
    assert [each.checked for each in verify_file_answers(quoted("B", "Câu 1: B"), file)] == [True]
    assert verify_file_answers(quoted("C", "Câu 1: C"), file) == []


def test_in_a_photo_it_is_kept_but_marked():
    file = Document(pages=[Page(number=1, lines=[Line(text="C?u l")], scanned_accuracy=0.4)], pictures={})
    assert [each.checked for each in verify_file_answers(quoted("B", "Câu 1: B"), file)] == [False]
