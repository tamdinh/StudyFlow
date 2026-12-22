# Question schema

`packages/question-schema` defines what a question says, as Zod schemas and plain functions. It knows
nothing about React or the database. The editor, the renderer, the spreadsheet import, document
import and the exam engine all go through it.

## Three documents

| Document    | Holds                                                 | Who may see it                            |
| ----------- | ----------------------------------------------------- | ----------------------------------------- |
| `content`   | The prompt, options, items                            | A student, while taking an exam           |
| `answerKey` | The correct answer, grading rules and the explanation | Its author. A student only after release  |
| `answer`    | What a student answered, finished or not              | The student's side, and the exam's author |

`questionBodySchema` parses the first two together, and refuses a key that names parts the content does not
have. `answerFits` does the same for an answer. Content and key carry `schemaVersion`, now 1. When the format changes, raise it and convert old rows as they are
read: published versions are never rewritten.

## Types

| Type                    | Content                   | Answer key                                             |
| ----------------------- | ------------------------- | ------------------------------------------------------ |
| `single_choice`         | `options`                 | `correctOptionId`                                      |
| `multiple_choice`       | `options`                 | `correctOptionIds`, `scoring`                          |
| `true_false`            |                           | `correct`                                              |
| `fill_blank`            | `blank` nodes in `prompt` | accepted answers per blank, `caseSensitive`, `scoring` |
| `numeric`               | `unit`                    | `value`, `tolerance`                                   |
| `matching`              | `left`, `right`           | `pairs`, `scoring`                                     |
| `ordering`              | `items`                   | `order`, `scoring`                                     |
| `short_answer`, `essay` |                           | `sampleAnswer`; a person grades it                     |
| `reading`               | passage, `questions`      | one key for each question                              |

Two entries of the specification's list are not types of their own, because any question can have them:
pictures, and formulas, tables and scientific notation.

- `scoring` is `all_or_nothing` or `partial`. `packages/scoring-engine` applies it.
- Text is compared without regard to extra spaces, the kind of apostrophe and, unless `caseSensitive`, case.
  A number is read with a decimal comma or point.
- Each question of a passage gets its own score, and keeps its own points in an exam.
- `right` and `items` are stored in the order of their random ids. The order an author typed them in
  would give the answer away. Create ids with `newPartId()` only.

## Rich text

A strict subset of Tiptap's JSON: paragraphs, headings, lists, tables, code, pictures, `inlineMath` and
`blockMath` (LaTeX, with `\ce{}` for chemistry), and `blank`. Unknown nodes are refused, so nothing
that is stored can carry HTML, links or pictures from other sites. A test checks that the editor
produces only what the schema accepts.

A picture is a reference to `question_assets`, which holds diagrams too. Audio is not supported yet.

## Questions from documents

`extractedQuestionSchema` is the simpler shape in which the document worker writes a question: texts, with
`$...$` for formulas, `![](id)` for pictures, `| a | b |` for tables and `___` for gaps, and answers as
letters or words. `bodyFromExtracted` turns it into `content` and `answerKey`. An answer that does not fit
the question is left out, never guessed, so `findProblems` reports it. The worker's `model.py` has the same
shape in Python.

## Drafts and publishing

The schemas accept an unfinished question, so a draft can be saved at any time. `findProblems` lists
what is missing, and publishing needs that list to be empty. Imports use the same rule: a question
without an answer key stays a draft.
