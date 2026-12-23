import pytest

from document_worker.exam import find_exam, subject_name
from document_worker.model import Document, ExtractedExam, Line, Page

QUESTIONS = "Câu 1. Lớp 7 có 30 bạn, làm bài trong 45 phút. Hỏi?\nA. 1\nB. 2\nCâu 2. Kiểm tra?"


def read(header: str) -> ExtractedExam:
    lines = [Line(text=line) for line in f"{header}\n{QUESTIONS}".strip().split("\n")]
    return find_exam(Document(pages=[Page(number=1, lines=lines)], pictures={}))


def test_a_usual_heading():
    assert read("""
TRƯỜNG TIỂU HỌC HOA MAI
<b>ĐỀ KIỂM TRA CUỐI HỌC KỲ I</b>
NĂM HỌC 2025 - 2026
Môn: Toán - Lớp 4
Thời gian làm bài: 40 phút (không kể thời gian phát đề)
Họ và tên: ................ Lớp: 4A
Hướng dẫn:
1. Đọc kỹ đề.
2. Không dùng máy tính.
PHẦN I. TRẮC NGHIỆM""") == ExtractedExam(
        title="ĐỀ KIỂM TRA CUỐI HỌC KỲ I NĂM HỌC 2025 - 2026",
        subject="Toán",
        grade=4,
        duration_minutes=40,
        instructions="1. Đọc kỹ đề.\n2. Không dùng máy tính.",
    )


def test_a_heading_in_a_table_and_in_two_languages():
    found = read("""| Hoa Mai School | SPRING MATHEMATICS CONTEST |
|  | FINAL ROUND 2025 |
|  | Grade/Lớp 5 |
Time/Thời gian: 1 hour 15 minutes""")
    assert found.title == "SPRING MATHEMATICS CONTEST FINAL ROUND 2025"
    assert (found.subject, found.grade, found.duration_minutes) == ("Toán", 5, 75)


def test_what_is_not_stated_stays_empty():
    # Not even from the questions, which mention a grade and a time.
    assert read("Họ và tên: ............ Lớp: ......\nPHẦN I. TRẮC NGHIỆM") == ExtractedExam()
    assert read("") == ExtractedExam()
    # Without questions that have numbers, nothing says where the heading ends.
    lines = [Line(text="Bài kiểm tra lớp 4"), Line(text="Tính nhẩm.")]
    assert find_exam(Document(pages=[Page(number=1, lines=lines)], pictures={})) == ExtractedExam()


@pytest.mark.parametrize(
    "header",
    [
        "Contest for grades 3 and 4\nTime: 60 minutes\nTime for part II: 30 minutes",
        "Đề thi lớp 4, 5",
        "Đề thi tuyển sinh vào lớp 10",
        "Years 3–4\nThis test takes some time.",
    ],
)
def test_what_is_not_clear_stays_empty(header):
    found = read(header)
    assert found.grade is None and found.duration_minutes is None


def test_a_sentence_about_the_exam_is_not_its_title():
    assert read("This test has 20 questions.\nThời gian làm bài kiểm tra: 40 phút").title is None


def test_names_of_subjects():
    assert subject_name("Mathematics") == subject_name(" Toán  học ") == "toán"
    assert subject_name("Lịch sử") == "lịch sử"
    assert subject_name(None) is subject_name("") is None
