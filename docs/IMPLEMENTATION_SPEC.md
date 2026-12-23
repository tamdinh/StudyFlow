
# ONLINE EXAM & LEARNING PLATFORM
## MVP – Product Requirements & Technical Implementation Specification

**Version:** 1.0  
**Status:** Approved for MVP implementation  
**Target:** Family and friends  
**Development model:** Solo developer + AI Coding Agents

> **Scope change, 2026-12-22.** The MVP is for parents who help their own children study and revise.
> Teachers are out of scope: no teacher role, no teacher-student relationships, no learning groups and no
> invitations from teachers. Where this document still gives something to a teacher, such as writing
> questions, building exams or grading, a parent does it. Where it describes something that only teachers
> need, it does not apply. The next priority is importing exams from PDF files and pictures accurately.
> This note wins over the rest of the document.

---

# 1. PRODUCT OVERVIEW

## 1.1. Product vision

Build a web-based online examination and learning platform that allows parents to create, manage, assign, and evaluate online tests for their children.

The platform must support both manually authored questions and AI-assisted question extraction from uploaded documents.

Students can take exams, complete assignments, practice questions, review mistakes, and track their learning progress.

The MVP is intended for a small group of family members and friends. The architecture should support future expansion without unnecessary infrastructure complexity.

## 1.2. Target users

Initial roles:

- **Parent:** Manage children, create questions, build exams, assign and grade them, monitor progress.
- **Student:** Take exams, practice questions, view results and learning history.
- **Platform Admin:** Manage platform-level configuration and users.

## 1.3. Initial subjects

- Mathematics
- English
- Science

The system must support additional subjects, grades, curricula, and topics without database redesign.

## 1.4. Platform scope

- Desktop-first web application.
- Responsive layouts for tablets and mobile browsers.
- Native mobile applications are not part of the MVP.
- Vietnamese is the initial interface language.
- The architecture must allow future English localization.

---

# 2. CORE PRODUCT FEATURES

## 2.1. User and student management

Implement:

- User registration and login.
- Parent account profiles.
- Student profiles.
- Parent-child relationships.
- Invitations to join a family.
- Role-based access control.
- User profile management.

A student profile may be associated with a login account or managed by a parent.

Do not assume every student must have an independent email address.

## 2.2. Subject and curriculum management

Hierarchical structure:

Subject → Grade → Curriculum → Topic → Subtopic

Example:

Mathematics
- Grade 5
  - Numbers
  - Fractions
  - Geometry
  - Measurements

English
- Grade 5
  - Vocabulary
  - Grammar
  - Reading
  - Listening

Science
- Grade 5
  - Biology
  - Physics
  - Chemistry
  - Earth Science

Requirements:

- Configurable subjects and grades.
- Configurable curriculum.
- Topics and subtopics.
- Question tags.
- Difficulty levels: Easy, Medium, Hard.
- Estimated completion time.

Avoid hardcoding a single curriculum into application logic.

## 2.3. Question Bank

Create a reusable question bank.

Each question should include:

- Subject.
- Grade.
- Curriculum.
- Topic and subtopic.
- Question type.
- Difficulty.
- Question content.
- Answer options, if applicable.
- Correct answer.
- Explanation.
- Score.
- Time estimate.
- Attached images or documents.
- Source document reference.
- Created by.
- Updated by.
- Version.
- Publication status.

Question statuses:

- Draft
- Pending Review
- Published
- Archived

Support manual creation, editing, duplication, search, filtering, and bulk import.

### Supported question types

1. Single Choice.
2. Multiple Choice.
3. True / False.
4. Fill in the Blank.
5. Numerical Answer.
6. Matching.
7. Ordering.
8. Short Answer.
9. Essay.
10. Image-based Question.
11. Reading Comprehension with multiple subquestions.
12. Questions containing mathematical formulas, tables, diagrams, and scientific notation.

Use a versioned, typed question schema.

The question renderer must be independent of the database implementation.

### Question content format

Use structured content blocks rather than storing everything as plain text.

Supported content blocks:

- Text.
- Heading.
- Image.
- Mathematical formula.
- Table.
- Audio reference.
- Diagram reference.
- Code or scientific notation where needed.

Use Tiptap for rich text editing, MathLive for formula input, and KaTeX for mathematical rendering.

## 2.4. Exam Builder

Teachers and parents can create exams using:

- Existing questions from the question bank.
- Newly authored questions.
- Randomly selected questions.
- Question groups.
- Fixed question order.
- Randomized question order.
- Randomized answer order where supported.

Exam configuration:

- Title.
- Description.
- Subject.
- Grade.
- Duration.
- Total score.
- Passing score.
- Start time.
- End time.
- Maximum attempts.
- Shuffle questions.
- Shuffle options.
- Show results immediately or later.
- Allow answer review.
- Exam mode.

Exam modes:

- Practice.
- Timed Exam.
- Homework Assignment.

Support exam preview before publication.

### Important: Exam snapshots

When a student starts an exam, create an immutable snapshot of the exam and its question versions.

Subsequent changes to the question bank must not modify an existing attempt.

## 2.5. Student Exam Experience

The exam interface must be simple and distraction-free.

Features:

- Display exam instructions.
- Display remaining time.
- Question navigator.
- Previous / Next navigation.
- Mark question for review.
- Save answers automatically.
- Resume after refresh or temporary disconnection.
- Submit confirmation.
- Final submission.
- Result display based on exam settings.

### Reliability requirements

- Server is authoritative for exam start and end times.
- Autosave must be debounced.
- Use idempotency keys for answer saves and submissions.
- Use attempt version numbers or sequence numbers to prevent stale updates.
- Recover unfinished attempts after refresh.
- Prevent duplicate submissions.
- Do not trust client-provided scores or exam completion timestamps.
- Validate exam availability on the server.

Do not expose correct answers or grading keys to the student before the permitted result-release time.

## 2.6. Grading Engine

Automatically grade:

- Single Choice.
- Multiple Choice.
- True / False.
- Fill in the Blank.
- Numerical Answer.
- Matching.
- Ordering.

Support configurable grading rules:

- Exact match.
- Case-insensitive comparison.
- Whitespace normalization.
- Numerical tolerance.
- Partial credit where configured.
- All-or-nothing scoring.

Essay and open-ended answers:

- Teacher grading.
- Optional AI-assisted grading.
- Rubric-based evaluation.
- Teacher confirmation for final grades.

AI grading must never silently become the authoritative final grade for consequential assessments.

Store grading results, grading method, rubric, and grader identity.

## 2.7. Assignment Management

Parents and teachers can:

- Assign an exam to one student.
- Assign an exam to multiple students.
- Set deadlines.
- Set attempt limits.
- Track completion.
- Review scores.
- Reassign exercises.

Students can see:

- Pending assignments.
- Completed assignments.
- Deadlines.
- Results.

## 2.8. Learning Analytics

Provide individual student reports.

Initial reports:

- Total exams completed.
- Average score.
- Highest score.
- Lowest score.
- Completion rate.
- Score progression over time.
- Accuracy by subject.
- Accuracy by topic.
- Time spent.
- Frequently incorrect questions.
- Learning history.

Create a Wrong Answer Notebook.

Each student should be able to review incorrect answers, explanations, and retry questions.

Keep analytics simple in the MVP. Avoid introducing a separate data warehouse.

## 2.9. AI Document-to-Exam Import

This is a core differentiating feature.

Users can upload:

- PDF.
- DOC.
- DOCX.
- JPG.
- PNG.
- Scanned documents.

Processing pipeline:

1. Upload document.
2. Validate file type and size.
3. Store original file.
4. Extract text and document layout.
5. Perform OCR if needed.
6. Detect question boundaries.
7. Extract questions and answer options.
8. Extract answer keys when present.
9. Extract images, tables, and formulas where possible.
10. Generate structured question data.
11. Validate the generated schema.
12. Present questions for human review.
13. Allow editing and correction.
14. Publish approved questions to the question bank.

### Human review is mandatory

AI extraction must never automatically publish questions.

Create a review interface with:

- Original document preview.
- Extracted question editor.
- Detected answer options.
- Detected correct answer.
- Confidence indicators.
- Source page and region references.
- Validation errors.
- Approve / Reject actions.

Keep the original document for traceability.

If an answer key is missing, do not invent an authoritative answer. Mark it as requiring teacher review.

### Initial processing tools

Python worker:

- PyMuPDF or equivalent PDF extraction.
- python-docx for DOCX.
- PaddleOCR for OCR.
- Marker or Pix2Text for document and mathematical content extraction, subject to testing.
- OpenAI API for structured extraction and normalization.

Start with text-based PDF and DOCX. Improve scanned documents and complex mathematical layouts incrementally.

OCR and AI processing must run asynchronously, not inside normal HTTP request handling.

---

# 3. APPROVED TECHNOLOGY STACK

## 3.1. Main application

| Layer | Technology |
|---|---|
| Frontend | Next.js App Router |
| Language | TypeScript |
| UI | Tailwind CSS |
| Components | shadcn/ui |
| Forms | React Hook Form + Zod |
| Rich text | Tiptap |
| Math editor | MathLive |
| Math rendering | KaTeX |
| Database platform | Supabase |
| Database | PostgreSQL |
| ORM | Drizzle ORM |
| Authentication | Supabase Auth |
| Authorization | PostgreSQL Row Level Security |
| File storage | Cloudflare R2 |
| Document processing | Python |
| AI | OpenAI API |
| Hosting | Dokploy |
| Source control | GitHub |
| CI/CD | GitHub Actions |

## 3.2. Architecture decisions

### Supabase

Use Supabase Cloud initially.

Use:

- Supabase Auth.
- Supabase PostgreSQL.
- Row Level Security.
- Supabase-generated APIs where appropriate.
- Supabase Realtime only when needed.

Do not introduce a second authentication provider.

The Next.js application must use the official Supabase client libraries.

### PostgreSQL

Use PostgreSQL as the primary source of truth.

Use Drizzle ORM for application-level database access.

Use migrations checked into Git.

Use PostgreSQL transactions for operations that must be atomic.

Use JSONB for flexible question content and answer structures, not as a replacement for relational tables.

### Cloudflare R2

Use R2 for:

- Original uploaded documents.
- Question images.
- Audio files.
- Diagrams.
- Generated exports.

Do not store large binary files directly in PostgreSQL.

Use private buckets and short-lived signed URLs for private files.

### Python Worker

Implement as a separate service.

Do not make the Next.js application perform OCR or large document processing.

The worker communicates through an internal API or a well-defined asynchronous job interface.

For the initial MVP, keep job orchestration simple. Do not introduce Redis/BullMQ unless the actual processing workload requires it.

### Rust

Rust is not required in the first MVP implementation.

Keep domain boundaries clean so a Rust service can later replace selected components such as:

- Exam Engine.
- Scoring Engine.
- Complex grading rules.
- High-throughput analytics.

Do not create empty Rust services or microservices before they provide actual value.

### Rattle

Do not use Rattle in the MVP. Its current limitations make it unsuitable as a production dependency.

---

# 4. SYSTEM ARCHITECTURE

Use a modular monolith for the initial product.

Logical modules:

1. Identity
2. Users
3. Families and Groups
4. Student Management
5. Subjects and Curriculum
6. Question Bank
7. Exam Builder
8. Exam Delivery
9. Grading
10. Assignments
11. Learning Analytics
12. Document Import
13. Notifications
14. File Management

Each module must have clearly defined responsibilities.

Avoid circular dependencies.

Keep business logic separate from React components and route handlers.

### Request flow

Browser → Next.js → Supabase

Use Next.js server-side routes and service modules for sensitive operations.

For ordinary, permission-safe CRUD, Supabase APIs may be used directly from the client with RLS protection.

For sensitive operations, use server-side code:

- Starting exams.
- Creating exam snapshots.
- Submitting attempts.
- Grading.
- Publishing questions.
- Assigning exams.
- Accessing private files.

Never expose the Supabase service-role key to the browser.

---

# 5. DATABASE DESIGN

Use UUID primary keys.

Use `created_at` and `updated_at` timestamps consistently.

Use foreign keys and appropriate unique constraints.

Use migrations for every schema change.

Initial tables:

## 5.1. Identity and access

- profiles
- families
- family_members
- learning_groups
- group_members
- student_profiles
- teacher_student_relationships

Supabase Auth owns authentication identities.

`profiles.id` should reference the Supabase Auth user ID.

## 5.2. Curriculum

- subjects
- grades
- curricula
- topics
- subtopics

Support configurable curriculum structures.

## 5.3. Question bank

- questions
- question_versions
- question_tags
- question_tag_relations
- question_assets

Store question content and answer configuration in typed JSONB structures.

Maintain immutable versions for published questions.

## 5.4. Exams

- exams
- exam_sections
- exam_questions
- exam_assignments
- exam_attempts
- exam_attempt_questions
- exam_answers
- exam_results

Important relationships:

- An exam contains multiple question references.
- An attempt belongs to one student and one exam.
- An attempt stores an immutable exam snapshot.
- An attempt has multiple answers.
- A result is derived from a submitted attempt.

## 5.5. Grading

- grading_rubrics
- grading_rubric_criteria
- grading_records
- grading_feedback

## 5.6. Learning analytics

- student_topic_progress
- student_question_history
- student_learning_events

Do not prematurely denormalize all reports.

Use indexed SQL queries and materialized views only when necessary.

## 5.7. Document import

- document_imports
- document_import_pages
- extracted_questions
- document_import_reviews

Track:

- Original file.
- Processing status.
- Worker errors.
- Extracted data.
- Confidence.
- Source page.
- Review status.
- Approved question ID.

## 5.8. Database design principles

- Use `workspace_id` or an equivalent ownership boundary for tenant-scoped data.
- Family and learning-group ownership must be explicit.
- Every sensitive query must enforce authorization.
- Use RLS for tenant isolation.
- Add indexes to frequently queried foreign keys.
- Add unique constraints for membership and idempotency.
- Use transactions for exam submission and grading.
- Keep audit records for sensitive actions.

---

# 6. SECURITY AND PRIVACY

The application handles information about children. Privacy and access control are mandatory from the beginning.

Requirements:

1. Enable RLS on all tables exposed through Supabase APIs.
2. Deny access by default.
3. Explicitly define access policies for every role.
4. A student can only view their own attempts and results.
5. A parent can only access children linked to their account.
6. A teacher can only access students and groups they are authorized to manage.
7. Never expose answer keys before result release.
8. Never expose service-role credentials in frontend code.
9. Store private documents in private storage.
10. Validate uploaded file types, size, and content.
11. Protect against malicious files and prompt injection in imported documents.
12. Record sensitive changes in an audit log.
13. Use HTTPS.
14. Apply appropriate rate limits to authentication and exam submission.
15. Provide data deletion and account management workflows.

Do not treat browser fullscreen or client-side restrictions as real anti-cheating security.

The server must be authoritative for exam state and grading.

---

# 7. USER INTERFACE

## 7.1. Parent / Teacher Dashboard

Pages:

- Dashboard.
- Students.
- Subjects.
- Question Bank.
- Create Question.
- Import Document.
- Import Review.
- Exam Builder.
- Exams.
- Assignments.
- Student Reports.
- Settings.

## 7.2. Student Dashboard

Pages:

- My Dashboard.
- Assigned Exams.
- Practice.
- Exam History.
- Results.
- Wrong Answer Notebook.
- Learning Progress.
- Profile.

## 7.3. UI principles

- Simple and readable.
- Desktop-first.
- Responsive.
- Accessible controls.
- Clear status indicators.
- Avoid unnecessary animations.
- Exam interface should minimize distractions.
- Support mathematical formulas and complex question content.

---

# 8. API AND BUSINESS LOGIC

Use versioned endpoints under `/api/v1`.

Suggested endpoint groups:

## Authentication and profiles

- `/api/v1/profile`
- `/api/v1/students`
- `/api/v1/families`
- `/api/v1/groups`

Authentication itself is handled by Supabase Auth.

## Question bank

- `/api/v1/questions`
- `/api/v1/questions/:id`
- `/api/v1/questions/:id/versions`
- `/api/v1/questions/:id/publish`

## Exams

- `/api/v1/exams`
- `/api/v1/exams/:id`
- `/api/v1/exams/:id/preview`
- `/api/v1/exams/:id/assign`

## Exam attempts

- `/api/v1/exam-attempts/start`
- `/api/v1/exam-attempts/:id`
- `/api/v1/exam-attempts/:id/answers`
- `/api/v1/exam-attempts/:id/submit`
- `/api/v1/exam-attempts/:id/result`

## Document import

- `/api/v1/document-imports`
- `/api/v1/document-imports/:id`
- `/api/v1/document-imports/:id/review`
- `/api/v1/document-imports/:id/approve`

## Analytics

- `/api/v1/students/:id/reports`
- `/api/v1/students/:id/progress`
- `/api/v1/students/:id/wrong-answers`

These are logical API contracts. Do not implement unnecessary endpoints if an operation can be securely handled through a service function or Supabase API.

Use Zod schemas for request and response validation.

Generate or maintain typed API contracts for future mobile applications.

---

# 9. TESTING REQUIREMENTS

Use:

- Vitest for unit tests.
- Playwright for end-to-end tests.
- Database integration tests.
- Supabase local development environment where appropriate.

Critical scenarios:

1. User registration and login.
2. Parent creates a student profile.
3. Teacher creates a question.
4. Question publication.
5. Exam creation.
6. Exam assignment.
7. Student starts an exam.
8. Student answers and refreshes the page.
9. Autosave and answer recovery.
10. Exam submission.
11. Automatic grading.
12. Result access control.
13. Parent report access.
14. Teacher access restrictions.
15. Document import.
16. Teacher review and approval.
17. RLS isolation between unrelated users.

Test exam submission for concurrent requests and duplicate submissions.

Test that a student cannot retrieve correct answers before authorized release.

Test that one family cannot access another family's private records.

---

# 10. REPOSITORY STRUCTURE

Use a monorepo.

```text
learning-platform/
├── apps/
│   ├── web/
│   │   ├── app/
│   │   ├── components/
│   │   ├── features/
│   │   ├── lib/
│   │   └── services/
│   │
│   └── document-worker/
│       ├── src/
│       ├── tests/
│       └── requirements.txt
│
├── packages/
│   ├── database/
│   │   ├── schema/
│   │   ├── migrations/
│   │   └── seed/
│   │
│   ├── validation/
│   ├── question-schema/
│   ├── exam-engine/
│   ├── scoring-engine/
│   ├── ui/
│   └── api-contracts/
│
├── infrastructure/
│   ├── docker/
│   └── dokploy/
│
├── docs/
│   ├── PRD.md
│   ├── ARCHITECTURE.md
│   ├── DATABASE.md
│   ├── QUESTION_SCHEMA.md
│   ├── API.md
│   ├── SECURITY.md
│   └── IMPLEMENTATION_PLAN.md
│
├── .github/
│   └── workflows/
│
├── docker-compose.yml
├── package.json
├── pnpm-workspace.yaml
└── README.md
```

Do not create empty packages just to match this structure. Introduce modules when implementation requires them.

---

# 11. DEPLOYMENT

Initial deployment:

- Next.js application on Dokploy.
- Python document worker on Dokploy.
- Supabase Cloud for Auth and PostgreSQL.
- Cloudflare R2 for files.
- GitHub Actions for CI/CD.

Do not self-host Supabase in the first MVP.

Keep credentials in environment variables or a secrets manager.

Never commit:

- Supabase service-role key.
- OpenAI API key.
- R2 access keys.
- Database passwords.
- JWT secrets.

Provide:

- Development environment.
- Staging environment if practical.
- Production environment.

Use separate credentials and database projects for development and production.

Implement database backup and periodically test restoration.

---

# 12. IMPLEMENTATION ROADMAP

Build incrementally. Do not generate the entire application in one pass.

## Phase 0 – Foundation

- Initialize monorepo.
- Configure Next.js and TypeScript.
- Configure Supabase.
- Configure Drizzle.
- Establish database migrations.
- Establish Zod schemas.
- Configure UI component system.
- Set up testing.
- Document architecture.

**Deliverable:** Working development environment and foundational architecture.

## Phase 1 – Identity and Student Management

- Authentication.
- Profiles.
- Family relationships.
- Teacher/student roles.
- Access control.
- Initial dashboard.

**Deliverable:** Users can log in and manage student profiles securely.

## Phase 2 – Question Bank

- Subjects and curriculum.
- Question CRUD.
- Question types.
- Rich text and math support.
- Question versioning.
- Search and filters.

**Deliverable:** Teachers and parents can build a reusable question bank.

## Phase 3 – Exam Engine

- Exam builder.
- Exam configuration.
- Assignments.
- Exam snapshots.
- Student exam interface.
- Autosave and recovery.
- Submission.
- Automatic grading.

**Deliverable:** Students can complete exams and receive results.

This is the first complete MVP milestone.

## Phase 4 – Document Import

- File upload.
- PDF and DOCX extraction.
- OCR.
- AI extraction.
- Structured question validation.
- Source preview.
- Human review.
- Question publishing.

**Deliverable:** Teachers can convert documents into editable online questions.

## Phase 5 – Learning Analytics

- Student reports.
- Progress tracking.
- Topic accuracy.
- Exam history.
- Wrong Answer Notebook.
- Parent dashboard.

**Deliverable:** Parents and teachers can monitor student learning progress.

## Phase 6 – Improvements

- More question types.
- Improved OCR.
- Listening exercises.
- More advanced analytics.
- Export and print.
- Mobile-friendly improvements.
- Optional Rust service for selected performance-critical logic.

---

# 13. MVP ACCEPTANCE CRITERIA

The MVP is considered complete when:

1. A parent or teacher can register and log in.
2. A parent can create and manage student profiles.
3. A teacher can create and publish questions.
4. The question bank supports the initial question types.
5. A user can create an exam from the question bank.
6. An exam can be assigned to a student.
7. A student can take an exam with a timer.
8. Answers are automatically saved.
9. A student can recover an unfinished attempt.
10. Submission is reliable and cannot be duplicated.
11. Objective questions are automatically graded.
12. Results can be viewed according to permissions.
13. Parents and teachers can see student performance.
14. PDF/DOCX/image imports can produce editable questions.
15. Imported questions require human approval before publication.
16. RLS prevents unauthorized access to private data.
17. The application can be deployed and operated through Dokploy.

---

# 14. AI CODING AGENT IMPLEMENTATION RULES

The AI Coding Agent must follow these rules.

## Architecture

- Follow this document as the source of truth.
- Do not replace the approved technology stack without explicit approval.
- Prefer modular monolith over microservices.
- Avoid premature abstraction.
- Avoid unnecessary dependencies.
- Keep business logic independent from UI components.
- Use PostgreSQL transactions for critical operations.

## Database

- All schema changes must use migrations.
- Never modify production schema manually without a migration.
- Add RLS policies with every new exposed table.
- Include indexes and constraints.
- Preserve data integrity.
- Do not store binary files in PostgreSQL.

## Security

- Never expose service-role credentials.
- Never trust client-provided scores.
- Never expose answer keys prematurely.
- Verify ownership and authorization on every sensitive operation.
- Test RLS policies.

## Code quality

- Use strict TypeScript.
- Avoid `any` unless explicitly justified.
- Use reusable components.
- Use consistent naming.
- Add tests for critical business logic.
- Keep documentation updated.
- Run lint, type checking, tests, and production build before considering a task complete.

## Agent workflow

For every implementation phase:

1. Read the relevant specification.
2. Inspect the existing repository.
3. Identify dependencies and affected modules.
4. Propose a short implementation plan.
5. Implement in small, reviewable tasks.
6. Add or update tests.
7. Run validation.
8. Update documentation.
9. Report completed work and remaining issues.

Do not silently skip failed tests.

Do not claim a feature is complete if it has only been scaffolded.

Do not implement all phases in a single large code-generation operation.

---

# 15. FINAL ARCHITECTURE DECISION

The approved MVP stack is:

| Component | Decision |
|---|---|
| Web application | Next.js + TypeScript |
| Backend platform | Supabase |
| Database | PostgreSQL |
| ORM | Drizzle ORM |
| Authentication | Supabase Auth |
| Authorization | PostgreSQL RLS |
| UI | Tailwind CSS + shadcn/ui |
| Forms | React Hook Form + Zod |
| Rich text | Tiptap |
| Math | MathLive + KaTeX |
| Document processing | Python |
| AI extraction | OpenAI API |
| File storage | Cloudflare R2 |
| Deployment | Dokploy |
| CI/CD | GitHub Actions |
| Future performance services | Rust, only when justified |

**Primary objective:** Deliver a reliable, usable online examination and learning platform for a small group of students as quickly as possible, without compromising data integrity, exam correctness, or privacy.

**Do not over-engineer the MVP. Build the complete learning workflow first.**
