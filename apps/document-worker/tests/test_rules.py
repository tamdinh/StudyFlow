import pytest
from conftest import FIXTURES

from document_worker.check import judge
from document_worker.model import Document, Line, Page
from document_worker.reading.margins import remove_margins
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


def test_numbers_that_text_recognition_misread():
    found = find("""
1. How many legs has a dog?
?. How many legs has a bird?
3... How many legs has a spider?
7. more than a bird
l4, How many legs has a fish?
5. How many legs has an ant?""")
    assert [question.number for question in found] == ["1", "2", "3", "4", "5"]
    assert found[2].prompt == "How many legs has a spider?\n7. more than a bird"


def test_rules_for_contestants_are_not_questions():
    found = find("""
Instructions:
1. Do not open the booklet.
2. No calculators.
The answer sheet
1. Use a pencil.
Questions 1 to 3, 5 marks each
1. What is 1 + 1?
2. What is 2 + 2?
3. What is 3 + 3?""")
    assert [question.prompt for question in found] == ["What is 1 + 1?", "What is 2 + 2?", "What is 3 + 3?"]
    assert {question.score for question in found} == {5}


def test_options_with_brackets_or_without_the_first_dot():
    first, second = find("""
1. Which is even?
(A) 3 (B) 5
(C) 8 (D) 9
2. Which is odd?
A 4 B. 5 C. 6""")
    assert first.options == ["3", "5", "8", "9"]
    assert second.options == ["4", "5", "6"]


def test_the_name_of_a_drawing_is_not_a_question():
    found = find("""
1. How many circles are there?
Question 1
2. How many squares are there?
Question 2""")
    assert [question.prompt for question in found] == [
        "How many circles are there?",
        "How many squares are there?",
    ]


def test_pages_after_the_last_question_are_not_part_of_it():
    advertisement = [Line(text=f"More about our courses, line {n}") for n in range(12)]
    pages = [Page(number=1, lines=[Line(text="1. How old is Lan?")]), Page(number=2, lines=advertisement)]
    (only,) = find_questions(Document(pages=pages, pictures={}))
    assert only.data.prompt == "How old is Lan?"


def test_lines_at_the_edge_of_every_page_are_removed():
    pages = [
        Page(
            number=n,
            lines=[
                Line(text="Winter exam, grade four" if n < 3 else "Winter exan, grade f0ur"),
                *[Line(text=f"{n}{m}. Question about {n * m}?") for m in range(4)],
                Line(text=f"Page {n} of 4"),
            ],
        )
        for n in range(1, 5)
    ]
    document = Document(pages=pages, pictures={})
    remove_margins(document)
    left = [line.text for page in document.pages for line in page.lines]
    assert not any("Page" in line or "Winter" in line for line in left)
    assert sum("Question about" in line for line in left) == 16


def test_a_page_that_is_there_twice():
    text = (
        "1. How old is the tree in this drawing?\n![](picture-{})\n2. How high is the tree in this drawing?"
    )
    pages = [
        Page(number=n, lines=[Line(text=line) for line in text.format(n).split("\n")]) for n in range(1, 3)
    ]
    found = find_questions(Document(pages=pages, pictures={}))
    assert [question.data.number for question in found] == ["1", "2"]


def test_two_exams_in_one_file_each_with_its_answers():
    exam = "Câu 1: {0}?\nA. a B. b C. c\nCâu 2: {0} nữa?\nA. d B. e C. f\nĐÁP ÁN\n1.{1} 2.{2}\n"
    found = find(exam.format("Hỏi", "B", "C") + exam.format("Đố", "A", "B"))
    assert [(q.prompt, q.answers) for q in found] == [
        ("Hỏi?", ["B"]),
        ("Hỏi nữa?", ["C"]),
        ("Đố?", ["A"]),
        ("Đố nữa?", ["B"]),
    ]


def test_the_heading_of_the_next_exam_is_not_part_of_an_option():
    first = Page(number=1, lines=[Line(text="Câu 1: Đố?"), Line(text="A. a B. b C. c")])
    second = Page(
        number=2,
        lines=[Line(text="TRƯỜNG ÁNH DƯƠNG"), Line(text="Câu 1: Hỏi?"), Line(text="A. d B. e C. f")],
    )
    found = find_questions(Document(pages=[first, second], pictures={}))
    assert [question.data.options for question in found] == [["a", "b", "c"], ["d", "e", "f"]]


def test_answers_from_a_separate_file():
    exam = "\n".join(f"Câu {n}. Hỏi {n}?\nA. a B. b C. c D. d" for n in range(1, 5))
    for key in [
        "ĐÁP ÁN\n1.A 2.B 3.C 4.D",
        "| Câu | 1 | 2 | 3 | 4 |\n| Đáp án | A | B | C | D |",
        "Câu 1.\nĐáp án: A\nCâu 2. Đáp án: B\nCâu 3. Ta thử từng số.\nChọn C.\nCâu 4: D",
    ]:
        # A table is one line.
        answers = [key] if key.startswith("|") else key.split("\n")
        document = Document(
            pages=[
                Page(number=1, lines=[Line(text=line) for line in exam.split("\n")]),
                Page(number=2, lines=[Line(text=line) for line in answers], is_answers=True),
            ],
            pictures={},
        )
        found = find_questions(document)
        assert [q.data.answers for q in found] == [["A"], ["B"], ["C"], ["D"]], key
        # Nothing of that file becomes a question or part of one.
        assert [q.page for q in found] == [1, 1, 1, 1]
        assert found[3].data.options == ["a", "b", "c", "d"]


@pytest.mark.parametrize("end", ["~ End of Paper ~", "--- HẾT ---", "<b>HẾT.</b>", "-- hết --"])
def test_the_end_of_the_paper_is_part_of_no_question(end):
    first, last = find(f"Câu 1. Số nào chẵn?\nCâu 2. Số nào lẻ?\n{end}\nGiám thị không giải thích gì thêm.")
    assert (first.prompt, last.prompt) == ("Số nào chẵn?", "Số nào lẻ?")


def test_a_word_that_only_looks_like_the_end_stays():
    (question,) = find("Câu 1. Điền từ còn thiếu vào chỗ trống.\nHết")
    assert question.prompt.endswith("Hết")
