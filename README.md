<p align="center">
  <img src="public/levelready.svg" alt="LevelReady logo" width="116" height="116" />
</p>

<h1 align="center">LevelReady</h1>

<p align="center">
  <strong>Exam practice for Cambridge B1 Preliminary, B2 First and C1 Advanced.</strong><br />
  Timed mock exams · Single exercises · AI speaking partners · Personalised feedback · Teacher marking
</p>

<p align="center">
  <a href="package.json"><img src="https://img.shields.io/badge/version-1.0.0-6548ca" alt="Version 1.0.0" /></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-24.12%2B-377f39?logo=nodedotjs&amp;logoColor=white" alt="Node.js 24.12 or later" /></a>
  <a href="https://nextjs.org/"><img src="https://img.shields.io/badge/Next.js-16-191931?logo=nextdotjs&amp;logoColor=white" alt="Next.js 16" /></a>
  <a href="https://www.typescriptlang.org/"><img src="https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&amp;logoColor=white" alt="TypeScript 7" /></a>
  <a href="#demo-and-ai"><img src="https://img.shields.io/badge/AI-optional-087c68" alt="AI optional" /></a>
</p>

<p align="center">
  <a href="#getting-started">Getting started</a> ·
  <a href="#levels-and-exam-format">Levels</a> ·
  <a href="#for-academies">For academies</a> ·
  <a href="#demo-and-ai">Demo and AI</a> ·
  <a href="docs/SETTINGS.md">Settings and privacy</a> ·
  <a href="#development">Development</a>
</p>

![LevelReady in light mode with all four papers and the free demo](docs/images/home.png)

LevelReady helps learners prepare for three Cambridge exams. Students take a full timed mock exam or practise one exercise at a time. Reading and Listening are marked against answer keys straight away. Writing and Speaking get personalised feedback, either from AI or from their teacher.

Academies can run LevelReady for their own students. Administrators set up groups, teachers see everything their students do, and teachers can generate exams, send them out and mark the work by hand or with AI.

## Levels and exam format

Each level has its own papers, timings, question counts and score scales. A student or teacher chooses a level for their account, and each exam keeps the level it was created with.

| Level | Reading & Use of English | Writing | Listening | Speaking |
| --- | :---: | :---: | :---: | :---: |
| **B1 Preliminary** | 6 parts · 45 min | 2 parts · 45 min | 4 parts · 30 min | 4 parts · 12 min |
| **B2 First** | 7 parts · 75 min | 2 parts · 80 min | 4 parts · 40 min | 4 parts · 14 min |
| **C1 Advanced** | 8 parts · 90 min | 2 parts · 90 min | 4 parts · 40 min | 4 parts · 15 min |

Each paper follows the structure of the Cambridge exam: multiple-choice and open cloze, word formation, key word transformations, reading comprehension, gapped text, multiple matching, a compulsory essay or email, a choice of writing task, listening extracts and interviews, and four Speaking parts with a partner. Scores are shown on the Cambridge English Scale, with a grade for each level.

<table>
  <tr>
    <td width="50%"><img src="docs/images/reading.png" alt="Reading Part 1 with editable gaps, answer choices and a countdown" /></td>
    <td width="50%"><img src="docs/images/speaking.png" alt="Speaking Part 3 with a five-branch discussion diagram in dark mode" /></td>
  </tr>
  <tr>
    <td align="center"><strong>Reading · Part 1</strong><br />Fill each gap, flag questions for review and watch the countdown.</td>
    <td align="center"><strong>Speaking · Part 3</strong><br />Discuss five ideas with a partner, then agree on a decision.</td>
  </tr>
</table>

## Getting started

Install [Node.js 24.12 or later](https://nodejs.org/). Download and extract the project, or clone it with Git.

**On Windows**, double-click [Start LevelReady.cmd](Start%20LevelReady.cmd). The first launch installs the dependencies and builds the app. Your browser opens at [127.0.0.1:3000](http://127.0.0.1:3000). Keep the terminal open while you practise, and press **Ctrl+C** to stop the server.

**From a terminal**, run these commands in the project folder:

```sh
npm ci
npm run build
npm start
```

Open [LevelReady](http://127.0.0.1:3000). To try it straight away, go to **Practice by part → Speaking → Collaborative task** and select **Use demo material**. Allow microphone access to record your voice. The demo needs no account and no API key.

### Set up the platform (academies)

Run these steps once, with the application stopped:

```sh
npm run init:platform -- --confirm-offline
npm run build
npm start
```

The command creates the platform administrator, `admin@levelready.local` by default, and prints the path to a file with a temporary password. Set `B2_PLATFORM_ADMIN_EMAIL` to use a different address. The administrator must change the password at first sign-in, then delete the temporary file. To issue a new temporary password later, run `npm run init:platform -- --reset-admin`.

If the database already contains exams from a single-user installation, run the legacy migration first (see below).

### Migrate a single-user installation

Stop LevelReady and run:

```sh
npm run migrate:legacy -- --confirm-offline
```

The command first saves a SQLite and media backup in a new directory beside the data directory. It then links your existing exams, results, recordings and usage to a private **Personal Workspace**, keeping their IDs. It works with both `studio.sqlite` and `b2ready.sqlite`. To choose where the backup goes, pass a new directory after `--confirm-offline`.

The command prints the path to a file with the owner's email and temporary password. Set `B2_PERSONAL_OWNER_EMAIL` before migrating to use a different email address. Running the command again only shows a record count and does not reset the owner's password. To issue a new temporary password, run `npm run migrate:legacy -- --reset-owner`.

On Windows, run the migration under the same Windows account that saved the key. On other systems, set `B2_CREDENTIAL_MASTER_KEY` (32 random bytes in hex) before migrating a locally saved key.

To make a backup without migrating, stop LevelReady and run:

```sh
npm run backup:migration -- --confirm-offline ../LevelReady-migration-backup
```

The snapshot includes committed database changes and the media folder. It leaves out API credentials and live sessions.

## For academies

Academies get their own space with accounts for administrators, teachers and students. Each person signs in with their own email and a temporary password that they change on first use.

- **Academy administrators** add teachers and students, reset passwords, and deactivate or delete accounts. They group students with one or more teachers, and they can block AI for an individual student.
- **Teachers** see their students and everything those students do: exams, practice, recordings and results. They can generate exams and send each student a personal copy. Writing and Speaking can be marked by hand or with AI.
- **Students** work in their own private library. When AI is not available for them, their Writing and Speaking go to their teacher, and they see example feedback until the teacher has marked the work.
- **The platform administrator** manages academies, their AI allowance and billing, and the platform-wide settings.

Teachers only see students who share an active group with them, and removing someone from a group removes that access straight away.

## Demo and AI

The demo works without an account or an API key. It has one complete exam for each level, with audio and photos, and it is marked against real answer keys. On a demo Writing or Speaking paper, **Submit now** keeps your answers on the computer and shows example feedback.

With AI available, students can generate new exams and exercises, and ask for personal feedback on Writing and Speaking. AI-generated papers are marked with personal feedback, and the report shows the available evidence for each Speaking criterion. Use **Retry** beside a failed part at any time.

| | Built-in demo | With AI |
| --- | --- | --- |
| Exam material | One complete exam per level, with audio and photos | New exams and single exercises, made for the student |
| Reading and Listening | Marked against answer keys | Marked against answer keys |
| Writing | Example marks and comments | Personal feedback on the student's own text |
| Speaking | Neural voices, scripted partner replies and sample feedback | AI conversation, transcription and feedback on the performance |

> [!IMPORTANT]
> AI usage is billed separately from any ChatGPT subscription. Each academy has a monthly allowance, and the platform checks it before it starts any paid work. Cost estimates can differ from the actual charges, and new conversations, transcriptions and assessments are charged even when you reuse a saved exam.

LevelReady runs on your own computer, on the loopback address. Accounts, academy data, exams and answers live in the main SQLite database. Recordings and photos stay in `data/media/` and are only available to the people who own them or who were sent the exam. AI features send the relevant content, answers or audio to the AI provider. You can delete Speaking recordings and transcripts from any report.

### Voice practice

In **Speaking Parts 3 and 4**, select **Start turn** and speak after the question. With **Hands-free turns** on, a pause of about two seconds passes the turn to your partner. Choose **Your turn** to interrupt and take the floor. Turn hands-free off to control the microphone yourself.

| Mode | How it works | Cost |
| --- | --- | --- |
| Demo | Scripted replies for each topic. Record, play back and practise timing. | Free |
| Economy | The partner answers a transcript of your last turn. This is the default for AI discussions. | Transcription, short replies and any paid voice |
| Live voice | A live conversation with natural interruptions. | Live audio usage plus transcription |

On Windows, [Enable local voices.cmd](Enable%20local%20voices.cmd) generates new recordings on your own computer. Run it once; the first install downloads a voice model. Generation can take several minutes. Marking, AI exam content and live calls still need AI access.

In Listening practice, you can change the speed from 0.8× to 1.2× without using an extra play. Full mock exams keep the original speed.

## Practice routine

- **Full exams** are numbered in the order they were created. Retakes keep the original number. Standalone practice has its own numbering. You can resume a paper or retake the same material without generating it again.
- **Reset part** and **Reset entire paper** appear after marking. Confirm to start a fresh timer with the same material. Other parts keep their answers.
- **Practice by part** lets you choose an exercise or a whole paper. Use the demo, generate new material or reuse a saved exam. These sessions do not change your exam results. Under **My practice**, filter by part to resume a session or review feedback.
- **Timing** shows elapsed time, and a countdown for timed attempts. The countdown continues below zero. You can edit answers until you submit the paper. Time spent away from the page still counts.
- **Listening** plays a short introduction once per part, then the recording. Only the question counts towards the two plays. **Play again** replays the question on its own.
- **Review** explains each mistake and suggests what to practise next. You can revise a Writing answer from its report.

Use **Delete exam** in Full exams or on the exam overview to remove an exam with its retakes, linked practice and recordings.

## Move to another computer

Exporting and importing exams is switched off for now: its menu entry and buttons are hidden, and `/api/transfer` is closed. To bring it back, set `transfer: true` in [lib/features.ts](lib/features.ts).

To move a whole installation, use the offline backup command above. Keep the data and media together, and enter the AI key again on the new computer.

Open a saved exam and choose **Print** to save it as a PDF. Choose **Blank exam**, **With solutions** or **With corrections**. The solutions version fills in the gaps and marks the correct choices for ready Reading and Listening parts. Writing and Speaking stay open tasks. Corrections require every paper in the selected exam to be marked.

## Development

Built with Next.js, React, TypeScript and SQLite. After `npm ci`, run `npm run dev` for live development. To run the same checks as [GitHub Actions](.github/workflows/ci.yml), stop the development server and run:

```sh
npm test
npm run build
npm run typecheck
npx playwright install chromium
npm run test:e2e
```

The tests use temporary data folders and a virtual microphone, and they make no paid requests.

---

Created by [Ángel Picado Cuadrado](https://github.com/angelcubo01).

LevelReady is an independent practice app with original exercises based on the Cambridge B1 Preliminary, B2 First and C1 Advanced exam formats. Cambridge English does not sponsor or endorse it. All scores shown are practice estimates.
