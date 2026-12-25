import re
import zipfile

import docx
import pytest
from conftest import FIXTURES
from docx.enum.text import WD_BREAK, WD_COLOR_INDEX
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls
from measure import measure
from PIL import Image

from document_worker.errors import ImportFailure
from document_worker.reading.omml import to_latex
from document_worker.reading.symbols import meaning
from document_worker.rules import find_questions

MATH = 'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"'
HALF = f"<m:oMath {MATH}><m:f><m:num><m:r><m:t>1</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f></m:oMath>"


def texts(document):
    return [line.text for page in document.pages for line in page.lines]


def test_pdf_keeps_what_plain_text_would_lose(read, tmp_path):
    document = read("pdf", FIXTURES / "exam.pdf")
    lines = texts(document)
    assert "A. 3,45 B. 3,54 C. 3,405 D. 3,5" in lines
    assert "A. 12 cm<sup>2</sup>" in lines
    assert "A. c<u>a</u>t B. h<u>a</u>t C. c<u>a</u>ke D. m<u>a</u>p" in lines
    assert "| Lan | Minh | Hoa |\n| 12 | 15 | 9 |" in lines
    # The drawing stands between the question and its options.
    assert lines.index("![](picture-1)") == lines.index("A. 12 cm<sup>2</sup>") - 1
    with Image.open(tmp_path / "work" / document.pictures["picture-1"]) as picture:
        assert 280 < picture.width < 310
    assert [page.number for page in document.pages] == [1, 2]
    assert all(page.image and page.scanned_accuracy is None for page in document.pages)
    region = document.pages[0].lines[0].region
    assert region and 0 < region.x < 0.2 and 0 < region.y < 0.2


def test_scan_is_read_by_text_recognition(read):
    (page,) = read("jpeg", FIXTURES / "exam.jpg").pages
    text = "\n".join(line.text for line in page.lines)
    assert "Số nào lớn nhất trong các số sau?" in text
    assert "C. 3,405" in text
    assert "B. Minh" in text
    assert page.scanned_accuracy and page.scanned_accuracy > 0.7


def test_scanned_pdf(read, tmp_path):
    scan = tmp_path / "scan.pdf"
    Image.open(FIXTURES / "exam.jpg").save(scan)
    (page,) = read("pdf", scan).pages
    assert page.scanned_accuracy
    assert any("Câu 1." in line.text for line in page.lines)


@pytest.mark.parametrize(
    ("name", "least_options"),
    [
        ("columns.pdf", 48),  # two columns
        ("fractions.pdf", 11),
        ("photo.jpg", 23),  # crooked, in perspective, with a shadow, on a table
        ("sideways.jpg", 10),
    ],
)
def test_how_well_whole_exams_are_read(name, least_options):
    score = measure(FIXTURES / name)
    assert score.found == score.questions, score.differences
    assert score.prompts / score.questions > 0.97, score.differences
    assert score.right_options >= least_options, score.differences
    assert score.right_answers >= score.answers - 1, score.differences
    assert score.wrong_answers == 0


def test_a_contest_paper(read, tmp_path):
    """Three pages with rules for contestants, page headers, large fractions, and options that are drawings."""
    document = read("pdf", FIXTURES / "contest.pdf")
    questions = [question.data for question in find_questions(document)]
    assert [(q.number, q.score, len(q.options)) for q in questions] == [
        ("1", 4, 5), ("2", 4, 5), ("3", 4, 5), ("4", 5, 0), ("5", 5, 0), ("6", 5, 0), ("7", None, 0), ("8", None, 0),
    ]  # fmt: skip
    assert questions[0].options == ["$15", "$18", "$21", "$27", "$30"]
    assert questions[1].prompt == "Which number makes this true? □ + 8 = 21"
    assert all(re.fullmatch(r"!\[\]\(picture-\d\)", option) for option in questions[2].options)
    with Image.open(tmp_path / "work" / document.pictures["picture-5"]) as darkest:
        assert darkest.convert("L").getpixel((darkest.width // 2, darkest.height // 4)) < 60  # type: ignore[operator]
    assert questions[3].prompt == r"Find the value of $\frac{2}{3+\frac{4}{1+\frac{5}{6}}}$ ."
    # A square with a few numbers beside the text is a drawing, not a table.
    assert questions[4].prompt.count("![](") == 1 and "|" not in questions[4].prompt
    assert questions[5].prompt.endswith("\n![](picture-6)") or questions[5].prompt.endswith(
        "\n![](picture-7)"
    )
    text = "\n".join(texts(document))
    assert "STAR MATHS" not in text and "Page" not in text


def test_a_line_is_as_high_as_its_formula_or_its_pictures(read):
    lines = [line for page in read("pdf", FIXTURES / "contest.pdf").pages for line in page.lines]
    heights = sorted(line.region.height for line in lines if line.region)
    letters = heights[len(heights) // 2]

    def height(text: str) -> float:
        (line,) = [line for line in lines if text in line.text]
        assert line.region
        return line.region.height

    # The frame around a question is made of these: without this, it would cut them in half.
    assert height("(A)  ![](picture-1)") > 2 * letters
    assert height("Find the value of") > 3 * letters


def test_braces_under_and_over_a_formula(read):
    """Braces and dots are not letters: a file has them as pictures or as curves."""
    document = read("pdf", FIXTURES / "braces.pdf")
    nine = r"9\times 9\times 9\times \cdots \times 9"
    two = r"2\times 2\times 2\times \cdots \times 2"
    assert texts(document) == [
        "1. What is the last digit of "
        rf"$\underbrace{{{two}}}_{{\text{{15 times}}}}\times \underbrace{{{nine}}}_{{\text{{20 times}}}}$ ?",
        r"2. How much is $\overbrace{4+4+4+4+4+4+4+4}^{8}$ ?",
        "3. Which number is half of 30?",
    ]
    assert not document.pictures


def test_letters_of_fonts_for_mathematics():
    def shown(text: str, font: str) -> str:
        return meaning({"text": text, "fontname": f"ABCDEF+{font}"})

    assert [shown(text, "SymbolMT") for text in ("\uf0b4", "\uf0b8", "\uf061", "\uf03e")] == [
        "×",
        "÷",
        "α",
        ">",
    ]
    assert shown("\uf04c", "MT-Extra") == "⋯"
    assert shown("\ufb01", "Gotham") == "fi"
    # It has to be looked at, instead of disappearing.
    assert shown("\uf123", "Unknown") == "[?]"


def test_a_photo_that_stands_on_its_head(read, tmp_path):
    turned = tmp_path / "turned.jpg"
    Image.open(FIXTURES / "exam.jpg").convert("RGB").rotate(180).save(turned)
    assert any("Câu 1." in line for line in texts(read("jpeg", turned)))


def test_drawing_on_a_scan_becomes_a_picture(read, tmp_path):
    document = read("jpeg", FIXTURES / "exam.jpg")
    lines = texts(document)
    assert "| Lan | Minh | Hoa |\n| 12 | 15 | 9 |" in lines
    assert "![](picture-1)" in lines
    with Image.open(tmp_path / "work" / document.pictures["picture-1"]) as picture:
        assert 1.2 < picture.width / picture.height < 1.9


def _numbered(paragraph, number_id: int, level: int) -> None:
    properties = paragraph._p.get_or_add_pPr().get_or_add_numPr()
    properties._add_numId().val = number_id
    properties._add_ilvl().val = level


def test_word_file(read, tmp_path):
    document = docx.Document()
    # Word writes "Câu 1:" and "A." itself, so they are not in the text of the paragraphs.
    numbering = document.part.numbering_part.element
    abstract = parse_xml(
        f'<w:abstractNum {nsdecls("w")} w:abstractNumId="90">'
        '<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="Câu %1:"/></w:lvl>'
        '<w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="upperLetter"/><w:lvlText w:val="%2."/></w:lvl>'
        "</w:abstractNum>"
    )
    numbering.insert(0, abstract)
    number_id = numbering.add_num(90).numId

    for prompt, options in [("Một nửa là", ["0,2", "0,5"]), ("Chọn số chẵn", ["3", "4", "5"])]:
        question = document.add_paragraph(prompt)
        _numbered(question, number_id, 0)
        if prompt == "Một nửa là":
            question.add_run(" ")
            question._p.append(parse_xml(HALF))
        for option in options:
            paragraph = document.add_paragraph()
            run = paragraph.add_run(option)
            if option == "4":
                run.font.highlight_color = WD_COLOR_INDEX.YELLOW
            _numbered(paragraph, number_id, 1)

    paragraph = document.add_paragraph("H")
    paragraph.add_run("2").font.subscript = True
    paragraph.add_run("O là ")
    paragraph.add_run("nước").underline = True
    paragraph.add_run().add_picture(str(FIXTURES / "exam.jpg"), width=100000)
    table = document.add_table(rows=1, cols=2)
    table.cell(0, 0).text, table.cell(0, 1).text = "x | y", "z"
    broken = document.add_paragraph("Công thức cũ ").add_run()
    broken._r.append(OxmlElement("w:object"))
    shape = OxmlElement("w:pict")
    shape.append(
        parse_xml(
            '<v:imagedata xmlns:v="urn:schemas-microsoft-com:vml" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId999"/>'
        )
    )
    broken._r.append(shape)
    document.add_paragraph().add_run().add_break(WD_BREAK.PAGE)
    document.add_paragraph("Trang hai")
    path = tmp_path / "exam.docx"
    document.save(str(path))

    result = read("docx", path)
    assert texts(result) == [
        "Câu 1: Một nửa là $\\frac{1}{2}$",
        "A. 0,2",
        "B. 0,5",
        "Câu 2: Chọn số chẵn",
        "A. 3",
        "B. <mark>4</mark>",
        "C. 5",
        "H<sub>2</sub>O là <u>nước</u>![](picture-1)",
        "| x \\| y | z |",
        "Công thức cũ [?]",
        "Trang hai",
    ]
    assert [len(page.lines) for page in result.pages] == [10, 1]
    assert list(result.pictures) == ["picture-1"]


@pytest.mark.parametrize(
    ("omml", "latex"),
    [
        ("<m:sSup><m:e><m:r><m:t>x</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup>", "{x}^{2}"),
        ("<m:rad><m:deg/><m:e><m:r><m:t>a×b</m:t></m:r></m:e></m:rad>", r"\sqrt{a\times b}"),
        (
            '<m:d><m:dPr><m:begChr m:val="{"/><m:endChr m:val=""/></m:dPr><m:e><m:eqArr>'
            "<m:e><m:r><m:t>x=1</m:t></m:r></m:e><m:e><m:r><m:t>y=2</m:t></m:r></m:e></m:eqArr></m:e></m:d>",
            r"\left\{ \begin{aligned}x=1 \\ y=2\end{aligned} \right.",
        ),
        (
            '<m:limLow><m:e><m:groupChr><m:e><m:r><m:t>1+1</m:t></m:r></m:e></m:groupChr></m:e>'
            "<m:lim><m:r><m:t>n</m:t></m:r></m:lim></m:limLow>",
            r"\underbrace{1+1}_{n}",
        ),
    ],
)  # fmt: skip
def test_formulas(omml, latex):
    assert to_latex(parse_xml(f"<m:oMath {MATH}>{omml}</m:oMath>")) == latex


def test_files_that_cannot_be_read(read, tmp_path):
    def failure(kind, content: bytes) -> str:
        path = tmp_path / "file"
        path.write_bytes(content)
        with pytest.raises(ImportFailure) as caught:
            read(kind, path)
        return caught.value.code

    assert failure("pdf", b"%PDF-1.7 and then nothing") == "damaged"
    assert failure("docx", b"PK\x03\x04") == "damaged"
    assert failure("png", b"\x89PNG\r\n\x1a\n") == "damaged"

    bomb = tmp_path / "bomb.docx"
    with zipfile.ZipFile(bomb, "w", zipfile.ZIP_DEFLATED) as archive:
        with archive.open("word/document.xml", "w") as entry:
            for _ in range(210):
                entry.write(bytes(1024 * 1024))
    assert failure("docx", bomb.read_bytes()) == "damaged"


def test_locked_and_long_pdfs(read, tmp_path):
    import pypdfium2

    long = pypdfium2.PdfDocument.new()
    for _ in range(31):
        long.new_page(100, 100)
    path = tmp_path / "long.pdf"
    long.save(path)
    with pytest.raises(ImportFailure, match="tooManyPages"):
        read("pdf", path)
    with pytest.raises(ImportFailure, match="password"):
        read("pdf", FIXTURES / "locked.pdf")


def test_reader_sees_no_secrets(read, tmp_path, monkeypatch):
    """The process that opens the file must not be able to give away a password."""
    monkeypatch.setenv("DATABASE_URL", "postgresql://secret")
    import subprocess

    seen = {}
    original = subprocess.run

    def spy(*args, **options):
        seen.update(options["env"])
        return original(*args, **options)

    monkeypatch.setattr(subprocess, "run", spy)
    read("pdf", FIXTURES / "exam.pdf")
    assert set(seen) == {
        "PATH",
        "PYTHONPATH",
        "HOME",
        "TMPDIR",
        "LANG",
        "OMP_THREAD_LIMIT",
        "OPENBLAS_NUM_THREADS",
    }
