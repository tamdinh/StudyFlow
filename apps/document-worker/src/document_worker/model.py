"""What passes between the steps, and what is stored for the web application."""

from typing import Literal

from pydantic import BaseModel, Field

SimpleType = Literal[
    "single_choice",
    "multiple_choice",
    "true_false",
    "fill_blank",
    "numeric",
    "matching",
    "ordering",
    "short_answer",
    "essay",
]
QuestionType = SimpleType | Literal["reading"]
FileType = Literal["pdf", "docx", "png", "jpeg"]
Method = Literal["ai", "rules"]
MAX_PARTS = 20


class Region(BaseModel):
    """A part of a page. Every value is a share of the page's width or height."""

    x: float
    y: float
    width: float
    height: float


class Line(BaseModel):
    """
    Text of a document, in the notation that `richTextFromImport` in `packages/question-schema`
    reads: `$latex$`, `![](picture-1)`, `| cell | cell |`, `<b>`, `<i>`, `<u>`, `<sup>`, `<sub>`. In
    addition, `<mark>` is around what the document highlights or prints in red.
    """

    text: str
    region: Region | None = None
    wraps: bool = False
    """The page ran out of room here: the next line of the page is the same paragraph."""


class Page(BaseModel):
    number: int
    lines: list[Line]
    image: str | None = None
    """File name of a picture of the page."""
    scanned_accuracy: float | None = None
    """From 0 to 1, as the text recognition judges itself. None when the text was in the file."""
    is_answers: bool = False
    """From the separate file of answers: no questions are in it."""


class FoundAnswer(BaseModel):
    """An answer as a file of answers states it. `FoundAnswer` in the database's schema is the same."""

    number: str
    answer: str
    explanation: str | None = None
    checked: bool = True
    """False when it was read from a picture and the line it comes from was not found again."""


class AskedQuestion(BaseModel):
    """A question without an answer, as the web application wrote it out. Same as in its schema."""

    key: str
    number: str
    page: int
    type: str
    passage: str | None = None
    prompt: str
    options: list[str] = Field(default_factory=list)
    unit: str = ""

    def all_texts(self) -> list[str]:
        return [self.passage or "", self.prompt, *self.options]


class SuggestedAnswer(BaseModel):
    """What a language model suggests. `SuggestedAnswer` in the database's schema is the same."""

    key: str
    answer: str
    reason: str
    sure: bool


Align = Literal["left", "center", "right"]


class TableLayout(BaseModel):
    """How a table is shown on its page."""

    words: list[str]
    """Those of all its cells, by which it is known again in the text of a question."""
    align: Align | None = None
    """Where it stands, if not at the left."""
    columns: list[Align]
    """On which side of its cells the text of each column is."""


class PictureLayout(BaseModel):
    """How a picture is shown: as large and as far to the side as on its page."""

    width: int
    """Percent of the width of the text."""
    align: Literal["center", "right"] | None = None


class Document(BaseModel):
    pages: list[Page]
    pictures: dict[str, str]
    """The file name of each picture that the text refers to, by its name there."""
    layouts: dict[str, PictureLayout] = Field(default_factory=dict)
    """By the same names. A picture without one keeps its own size."""
    tables: list[TableLayout] = Field(default_factory=list)


class Part(BaseModel):
    """The one place of one page that is to be read, for a single question."""

    page: int
    region: Region


class ExtractedFields(BaseModel):
    """Matches `extractedQuestionSchema` in `packages/question-schema/src/extracted.ts`."""

    prompt: str
    options: list[str] = Field(default_factory=list)
    left: list[str] = Field(default_factory=list)
    right: list[str] = Field(default_factory=list)
    unit: str = ""
    answers: list[str] = Field(default_factory=list)
    explanation: str | None = None
    score: float | None = None

    def texts(self) -> list[str]:
        """What the document says before any answer."""
        return [self.prompt, *self.options, *self.left, *self.right]


class ExtractedPart(ExtractedFields):
    type: SimpleType


class ExtractedQuestion(ExtractedFields):
    number: str | None = None
    type: QuestionType
    questions: list[ExtractedPart] = Field(default_factory=list)
    layouts: dict[str, PictureLayout] = Field(default_factory=dict)
    """Of the pictures in all the texts, by their ids."""

    def all_texts(self) -> list[str]:
        return [*self.texts(), *(text for part in self.questions for text in part.texts())]


class ExtractedExam(BaseModel):
    """
    What the document says about the exam as a whole, and nothing else: a field that it does not
    state is None. Matches `extractedExamSchema` in `packages/question-schema/src/extracted.ts`.
    """

    title: str | None = None
    subject: str | None = None
    """As printed: "Toán", "Mathematics"."""
    grade: int | None = None
    duration_minutes: int | None = Field(default=None, serialization_alias="durationMinutes")
    instructions: str | None = None


Warning = Literal[
    "answerUnverified",
    "answerFromMarks",
    "checkFormulas",
    "missingPicture",
    "unreadablePart",
    "textDiffers",
    "scanned",
]


class FoundQuestion(BaseModel):
    """A question, where it is, and how much to trust it."""

    data: ExtractedQuestion
    page: int
    region: Region | None = None
    confidence: float = 1.0
    warnings: list[Warning] = Field(default_factory=list)
