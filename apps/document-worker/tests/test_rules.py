from conftest import FIXTURES

from document_worker.check import judge
from document_worker.model import Document, Line, Page
from document_worker.rules import find_questions


def find(text: str):
    lines = [Line(text=line) for line in text.strip().split("\n")]
    return [q.data for q in find_questions(Document(pages=[Page(number=1, lines=lines)], pictures={}))]


def test_an_exam_as_schools_write_it(read):
    document = read("pdf", FIXTURES / "exam.pdf")
    found = find_questions(document)
    for question in found:
        judge(question, document, by_model=False)
    data = [question.data for question in found]
    assert [(q.number, q.type, q.answers) for q in data] == [
        ("1", "single_choice", ["B"]),
        ("2", "single_choice", ["A"]),
        ("3", "single_choice", ["C"]),
        ("4", "single_choice", ["B"]),
        ("5", "fill_blank", ["5000"]),
        ("6", "numeric", ["48"]),
        ("7", "essay", []),
    ]
    assert data[0].options == ["3,45", "3,54", "3,405", "3,5"]
    assert data[1].score == 1.5
    assert data[1].prompt.endswith("bao nhiêu?\n![](picture-1)")
    assert data[2].options[0] == "c<u>a</u>t"
    assert data[3].prompt.endswith("| Lan | Minh | Hoa |\n| 12 | 15 | 9 |")
    assert data[4].prompt == "Điền số thích hợp: 5 km = ___ m"
    # The dotted line to write on is not part of the question.
    assert data[5].prompt.endswith("(km/giờ).")
    assert [question.page for question in found] == [1, 1, 1, 1, 2, 2, 2]
    first, second = found[0].region, found[1].region
    assert first and second and first.y + first.height <= second.y
    assert found[0].confidence == 0.95


def test_answers_in_every_usual_form():
    questions = "\n".join(f"Câu {n}: Hỏi {n}?\nA. a B. b C. c D. d" for n in range(1, 5))
    for key in [
        "ĐÁP ÁN\n1.A 2.B 3.C 4.D",
        "BẢNG ĐÁP ÁN\n1-A; 2-B; 3-C; 4-D",
        "ANSWER KEY\nCâu 1: A\nCâu 2: B\nCâu 3: C\nCâu 4: D",
        "Đáp án:\n| 1 | 2 | 3 | 4 |\n| A | B | C | D |".replace("|\n|", "|\u2028|"),
        "HƯỚNG DẪN CHẤM\n| Câu 1 | A |\u2028| Câu 2 | B |\u2028| Câu 3 | C |\u2028| Câu 4 | D |",
    ]:
        lines = [Line(text=t.replace("\u2028", "\n")) for t in f"{questions}\n{key}".split("\n")]
        found = find_questions(Document(pages=[Page(number=1, lines=lines)], pictures={}))
        assert [q.data.answers for q in found] == [["A"], ["B"], ["C"], ["D"]], key


def test_an_answer_that_is_marked_or_below():
    marked, below = find(
        "Câu 1. Chọn số chẵn.\nA. 3\n<u>B</u>. 4\nC. 5\n"
        "Câu 2. 2 + 3 = ?\nA. 5\nB. 6\nĐáp án: A\nLời giải: Đếm thêm 3."
    )
    assert marked.answers == ["B"] and marked.options == ["3", "4", "5"]
    assert below.answers == ["A"] and below.explanation == "Đếm thêm 3."
    assert below.options == ["5", "6"]


def test_no_answer_is_ever_invented():
    # Nothing marked, everything marked, a letter that is no option, and numbers that start again.
    texts = [
        "Câu 1. Hỏi?\nA. a\nB. b",
        "Câu 1. Hỏi?\n<mark>A. a</mark>\n<mark>B. b</mark>",
        "Câu 1. Hỏi?\nA. a\nB. b\nĐáp án: E",
        "Phần I\nCâu 1. Hỏi?\nA. a\nB. b\nPhần II\nCâu 1. Hỏi?\nA. a\nB. b\nĐÁP ÁN\n1.A 2.B",
    ]
    for text in texts:
        assert all(question.answers == [] for question in find(text)), text


def test_what_only_looks_like_an_option_or_a_question():
    triangle, vitamin = find(
        "1. Cho tam giác ABC vuông tại A. Tính góc C.\n2. Vitamin nào có trong cà rốt?\n"
        "A. Vitamin A. Đúng\nB. Vitamin C\n7. không phải câu hỏi"
    )
    assert triangle.type == "short_answer" and "vuông tại A. Tính góc C." in triangle.prompt
    assert vitamin.options == ["Vitamin A. Đúng", "Vitamin C\n7. không phải câu hỏi"]


def test_a_passage_between_questions_goes_to_the_next_one():
    passage = "Lan has a cat. " * 12
    first, second = find(
        f"Question 1. Hi?\nA. a\nB. b\nRead the passage and answer.\n{passage}\nQuestion 2. What?\nA. a\nB. b"
    )
    assert first.options == ["a", "b"]
    assert second.prompt.startswith("Read the passage") and second.prompt.endswith("What?")


def test_true_or_false():
    (question,) = find("Câu 1. Đúng hay sai: Mặt Trời mọc ở hướng Đông.\nĐáp án: Đúng")
    assert (question.type, question.answers) == ("true_false", ["true"])


def test_solutions_below_each_question_are_not_a_list_of_answers():
    found = find("\n".join(f"Câu {n}. Hỏi {n}?\nA. a\nB. b\nLời giải\nVì thế." for n in range(1, 5)))
    assert [question.number for question in found] == ["1", "2", "3", "4"]
    assert all(question.explanation == "Vì thế." for question in found)
