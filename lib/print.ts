import { all, AppError, fromJson } from './db'
import { PAPERS, PAPER_IDS, answerText, hasSolutions, overallScore, taskKey, type Paper, type Question, type Report, type Scope, type Unit, type UnitStatus } from './exam'
import { getRunRow, materialNumber } from './runs'

const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, ch =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!)
const lines = (value: unknown) => esc(value).replace(/\n/g, '<br>')
const para = (value: unknown) => '<p>' + lines(value) + '</p>'
/** Answers are stored lower-case so they can be compared. Restore normal capitals for people who read the printed key. */
const alwaysCapital = new Map(['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday','January','February','March','April','June','July','August','September','October','November','December','English'].map(word => [word.toLowerCase(), word]))
export function readable(answer: string, context = '') {
  const names = new Set([...context.matchAll(/\b[A-Z][a-z]{2,}\b/g)].map(match => match[0]).filter(word => !/^(The|You|Write|Complete|Use|Choose|Read|Match|Part|Which|What|Why|How|Where|When|Who|Did|Does|Is|Are|Have|Has|Had|Do|If|It|He|She|We|They)$/.test(word)))
  const lower = new Map([...names].map(name => [name.toLowerCase(), name]))
  const fixed = answer.replace(/[A-Za-z]+(?:[’'][a-z]+)?/g, word => {
    const [stem, ...rest] = word.split(/(?=[’'])/)
    const tail = rest.join('')
    if (stem === 'i') return 'I' + tail
    return (lower.get(stem) ?? alwaysCapital.get(stem) ?? stem) + tail
  })
  return /^[a-z]/.test(fixed) && fixed.includes(' ') ? fixed[0].toUpperCase() + fixed.slice(1) : fixed
}
function solution(question: Question) {
  const text = answerText(question, question.key.answers[0])
  const shown = question.options.length ? text : readable(text, [question.prompt, question.stem ?? ''].join(' '))
  return '<strong class="solution">' + esc(shown) + '</strong>'
}
function options(question: Question, solved: boolean) {
  return '<div class="options">' + question.options.map(option => {
    const correct = solved && question.key.answers.includes(option.id)
    return '<div' + (correct ? ' class="correct-option"' : '') + '><b>' + esc(option.id) + '</b> ' +
      lines(option.text) + (correct ? ' ✓' : '') + '</div>'
  }).join('') + '</div>'
}

function printExercises(unit: Unit, solved: boolean, responses?: Record<string, string>) {
  const { questions, paper, part } = unit
  const reading = paper === 'reading'
  const cloze = reading && part === 1
  const matching = (reading && [6, 7].includes(part)) || (paper === 'listening' && part === 3)
  const shared = matching && questions.length > 0 && questions.every(q =>
    q.options.length === questions[0].options.length && q.options.every((o, i) =>
      o.id === questions[0].options[i].id && o.text === questions[0].options[i].text))
  const response = (q: Question) => responses?.[taskKey(paper, part, q.id)] || 'No answer'
  const stem = (q: Question) => q.stem ? ' <b class="stem">' + esc(q.stem) + '</b>' : ''
  const field = (q: Question) => {
    if (solved) return solution(q)
    if (responses) return '<strong class="student-answer">' + esc(response(q)) + '</strong>'
    return '<span class="gap"></span>'
  }

  // Keep the word root and the space for its answer together in the passage.
  const inPassage = new Set<number>()
  let html = ''
  for (const passage of unit.passages) {
    const text = lines(passage.text).replace(/(<br>){2,}/g, '<span class="paragraph"></span>').replace(/\{\{(\d+)\}\}/g, (marker, n) => {
      const q = questions.find(q => q.number === Number(n))
      if (!q) return marker
      inPassage.add(q.number)
      if (solved && cloze) return solution(q)
      const inlineOnly = !q.options.length || shared
      return '<span class="' + (inlineOnly ? 'question' : 'slot') + '">' +
        (solved ? '' : '<b>(' + q.number + ')</b> ') + field(q) + stem(q) + '</span>'
    })
    html += card(passage.label, '<div class="passage">' + text + '</div>')
  }
  if (shared) html += '<div class="bank">' + options(questions[0], false) + '</div>'

  const rows = questions.map(q => {
    const inText = inPassage.has(q.number)
    if (inText && (shared || !q.options.length)) return ''
    let row = '<b class="number">' + q.number + '.</b> '
    if (inText) return '<div class="question choices">' + row + options(q, solved) + '</div>'
    const marker = paper === 'listening' && part === 2 ? /_{3,}/ : /\{\{\d+\}\}/
    const inline = marker.test(q.prompt)
    const prompt = lines(q.prompt).replace(marker, () => field(q))
    if (shared) {
      row += prompt + ' ' + (solved ? '<b class="correct-option">' + esc(q.key.answers[0]) + '</b>' : field(q))
    } else {
      row += stem(q) + ' ' + prompt
      if (q.options.length) {
        row += options(q, solved)
        if (responses) row += '<div class="student-answer"><b>Your answer</b> ' + esc(answerText(q, response(q))) + '</div>'
      } else if (!inline) row += ' ' + field(q)
    }
    return '<div class="question">' + row + '</div>'
  }).join('')
  return html + (rows ? '<div class="questions">' + rows + '</div>' : '')
}
const safeMedia = (url: string) => /^\/api\/assets\/[a-f0-9-]{36}$/.test(url) || /^\/demo\/(?:(?:b1|b2|c1)\/)?[a-z0-9-]+\.(?:webp|png|jpg|wav)$/.test(url)
const card = (title: string, value: string) => '<section class="card"><h3>' + esc(title) + '</h3>' + value + '</section>'

export function printable(id: string, mode: string) {
  if (!['blank', 'solutions', 'corrected'].includes(mode)) throw new AppError(400, 'Choose a print version.')
  const origin = getRunRow(id)
  const scope = fromJson<Scope>(origin.scope)
  const rows = all<UnitStatus & { content: string | null }>('SELECT paper,part,state,content FROM units WHERE run_id=? ORDER BY rowid', id)
  const units = rows.filter(u => u.state === 'ready' && u.content)
  const partial = units.length !== rows.length
  if (mode === 'solutions' && !hasSolutions(units)) throw new AppError(409, 'Solutions require a ready Reading or Listening part.')
  if (mode !== 'solutions' && partial) throw new AppError(409, 'Wait for all parts to finish before printing.')
  const attempts = all<{ paper: Paper; state: string; answers: string; report: string | null }>('SELECT paper,state,answers,report FROM attempts WHERE run_id=?', id)
  if (mode === 'corrected' && (!attempts.length || attempts.some(a => a.state !== 'graded' || !a.report) ||
    ![...new Set(units.map(u => u.paper))].every(p => attempts.some(a => a.paper === p)))) {
    throw new AppError(409, 'Complete and mark every paper in this item before printing corrections.')
  }
  const heading = 'LevelReady ' + (scope.mode === 'exam' ? 'Exam' : 'Practice') + ' #' + materialNumber(id)
  const allReports = mode === 'corrected' ? attempts.filter(a => a.report).map(a => fromJson<Report>(a.report!)) : []
  const total = overallScore(allReports.flatMap(report => report.skills))
  let content = '<header class="cover"><h1>' + esc(heading) + '</h1><span>' +
    (mode === 'blank' ? 'Candidate paper' : mode === 'solutions' ? 'Paper and answer key' : 'Answers and feedback') +
    '</span>' + (mode === 'blank' ? '<span class="meta">Name __________________________ &nbsp; Date ______________</span>' : '') +
    (partial ? '<p><strong>Partial paper</strong> · ' + units.length + ' of ' + rows.length + ' parts ready. Unfinished parts are omitted.</p>' : '') +
    (mode === 'corrected' ? '<p>Overall estimated score · ' + (total.overall ?? 'Not available') + (total.grade ? ' · ' + esc(total.grade) : '') + '</p>' : '') + '</header>'

  for (const paper of PAPER_IDS) {
    const paperUnits = units.filter(u => u.paper === paper).map(u => fromJson<Unit>(u.content!)).sort((a,b) => a.part - b.part)
    if (!paperUnits.length) continue
    const solved = mode === 'solutions' && (paper === 'reading' || paper === 'listening')
    const saved = mode === 'corrected' ? attempts.find(a => a.paper === paper) : undefined
    const answers = saved ? fromJson<Record<string,string>>(saved.answers) : {}
    const report = saved?.report ? fromJson<Report>(saved.report) : undefined
    content += '<article class="paper ' + paper + '"><div class="paper-title"><h1>' + esc(PAPERS[paper].label) + '</h1>' +
      PAPERS[paper].minutes + ' minutes · ' + paperUnits.length + (paperUnits.length === 1 ? ' part' : ' parts') + '</div>'
    if (paper === 'listening') content += '<p class="instructions">Play the recordings in LevelReady.</p>'
    for (const unit of paperUnits) {
      content += '<section class="part p' + unit.part + '"><h2>Part ' + unit.part + ' · ' + esc(unit.title) +
        '</h2><p class="instructions">' + lines(unit.instructions) + '</p>'
      content += printExercises(unit, solved, saved ? answers : undefined)
      for (const task of unit.writing) {
        content += card(task.genre + ' · ' + task.title, para(task.prompt) +
          (task.points.length ? '<ul>' + task.points.map(p => '<li>' + esc(p) + '</li>').join('') + '</ul>' : '') +
          (mode === 'corrected' ? '<div class="student-answer"><b>Your answer</b>' + para(answers[taskKey(paper, unit.part, task.id)] || 'No answer') + '</div>' : ''))
      }
      if (unit.writing.length && mode === 'blank') {
        content += '<div class="writing-lines">' + '<div></div>'.repeat(unit.writing.length === 1 ? 24 : 20) + '</div>'
      }
      if (unit.speaking) {
        const s = unit.speaking
        if (!s.ideas.length) content += para(s.question)
        if (s.visuals.length) content += '<div class="photos">' + s.visuals.filter(v => safeMedia(v.url)).map((v,i) =>
          '<figure><div class="photo' + (v.quadrant !== undefined ? ' quad q' + v.quadrant : '') + '" style="background-image:url(\'' + esc(v.url) + '\')"></div><figcaption>' + esc(s.photos[i] || '') + '</figcaption></figure>').join('') + '</div>'
        if (s.ideas.length) content += '<figure class="spider"><figcaption>' + esc(s.question) + '</figcaption>' + s.ideas.map((idea, i) => '<div class="node n' + i + '">' + esc(idea) + '</div>').join('') + '</figure>'
        if (s.followUp) content += para(s.followUp)
        if (s.decision) content += para(s.decision)
        if (s.questions.length) content += '<ul>' + s.questions.map(q => '<li>' + esc(q) + '</li>').join('') + '</ul>'
      }
      content += '</section>'
    }
    if (solved || mode === 'corrected') {
      content += '<section class="answer-key"><h2>' + (mode === 'solutions' ? 'Answer key' : 'Results and feedback') + '</h2>'
      if (solved) for (const unit of paperUnits) {
        if (unit.questions.length) content += card('Part ' + unit.part, '<div class="key-grid">' + unit.questions.map(q => '<div><b>' + q.number + '</b> ' + esc(q.key.answers.join(' / ')) + '</div>').join('') + '</div>')
      }
      if (solved && paper === 'listening') for (const unit of paperUnits) {
        content += card('Part ' + unit.part + ' · Transcript', unit.clips.map((clip, i) =>
          (unit.clips.length > 1 ? '<b>' + (i + 1) + '.</b> ' : '') + clip.lines.map(l => lines(l.text)).join('<br>')
        ).map(text => '<p>' + text + '</p>').join(''))
      }
      if (mode === 'corrected' && report) {
        content += '<div class="score-grid">' + report.skills.map(score => '<div><b>' + esc(score.skill) + '</b><br>' + score.raw + ' / ' + score.max + ' · Scale ' + (score.scale ?? '&lt;122') + (score.outside ? '*' : '') + '</div>').join('') + '</div>'
        if (report.overall !== null) content += para('Overall estimate ' + report.overall + (report.grade ? ' · ' + report.grade : ''))
        for (const f of report.parts) {
          content += card(f.title + (f.points !== null ? ' · ' + f.points + ' / ' + f.max : ''), para(f.summary) +
            (f.outcomes?.map(o => '<p><b>Question ' + o.number + ' · ' + o.earned + '/' + o.max + '</b><br>Your answer: ' + esc(o.answer || 'No answer') + '<br>Correct: ' + esc(o.correct.join(' / ')) + '<br>' + esc(o.explanation) + '</p>').join('') || '') +
            (f.criteria?.map(c => '<p><b>' + esc(c.name) + ' · ' + (c.score ?? 'Not assessed') + '/5</b><br>' + esc(c.evidence) + '<br>' + esc(c.advice) + '</p>').join('') || '') +
            (f.strengths?.length ? '<p><b>Strengths</b> ' + esc(f.strengths.join(' ')) + '</p>' : '') +
            para('Improve: ' + f.priority) + para('Practice: ' + f.exercise) + (f.revision ? para('Revision: ' + f.revision) : ''))
        }
        if (report.turns?.length) content += card('Speaking transcript', report.turns.map(t => '<p><b>' + esc(t.role) + '</b> ' + lines(t.text) + '</p>').join(''))
      }
      content += '</section>'
    }
    content += '</article>'
  }
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(heading)} · ${esc(mode)}</title>
  <style>
  @page {
    size: A4;
    margin: 12mm 12mm 14mm;
    @bottom-center {content: "LevelReady · " counter(page) " / " counter(pages); font: 9pt Arial; color: #555}
  }
  * {box-sizing:border-box}
  body {margin:0; font:10.5pt/1.35 Arial,sans-serif; color:#17203a; overflow-wrap:anywhere; orphans:3; widows:3}
  h1,h2,h3 {line-height:1.2; margin:0; break-after:avoid}
  h1 {display:inline-block; font-size:15pt; margin-right:4mm}
  h2 {font-size:12pt; border-bottom:1px solid #9396a5; margin:4mm 0 1mm; padding-bottom:1mm}
  h3 {font-size:11pt; margin:2mm 0 1mm}
  p,ul {margin:1mm 0}
  ul {padding-left:6mm}
  .cover,.paper-title,.instructions {break-after:avoid}
  .cover {border-bottom:2px solid #34286b; padding-bottom:2mm; font-size:10pt}
  .cover h1 {font-size:13pt; color:#34286b}
  .meta {float:right}
  .paper-title {padding-top:3mm}
  .instructions {font-style:italic; margin-bottom:2mm}
  .solution,.correct-option,.student-answer {color:#175443; font-weight:bold; text-decoration:underline; text-underline-offset:2px}
  .student-answer {color:#3a3473}
  .passage {line-height:1.45}
  .paragraph {display:block; height:1.5mm}
  .blank .passage .question,.slot {white-space:nowrap}
  .gap {display:inline-block; width:10mm; height:6mm; border-bottom:1px solid #222}
  .reading .p2 .gap {width:27mm}
  .reading .p3 .gap {width:36mm}
  .reading .p4 .gap {width:68mm}
  .listening .p2 .gap {width:43mm}
  .stem {font-size:9.5pt; letter-spacing:.03em}
  .reading .p5 {font-size:10pt; line-height:1.26}
  .reading .p5 .passage {line-height:1.32}
  .reading .p7 .card {margin-top:2mm}
  .reading .p7 .card h3,.reading .p7 .passage {display:inline; margin-right:2mm}
  .reading .p7 .passage {line-height:1.35}
  .reading .p4 .stem {float:right; margin-left:3mm}
  .questions {margin-top:2mm}
  .questions .question {break-inside:avoid; padding:1.2mm 0 1.2mm 8mm; text-indent:-8mm}
  .number {display:inline-block; width:6.5mm; text-indent:0}
  .options,.questions .student-answer {text-indent:0}
  .options {display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:0 3mm; margin-top:.6mm}
  .options div {padding-left:5mm; text-indent:-5mm; break-inside:avoid}
  .options b {display:inline-block; width:4mm; text-indent:0}
  .questions .choices {display:flex; padding:.5mm 0; text-indent:0}
  .choices .options {flex:1; grid-template-columns:repeat(4,minmax(0,1fr)); margin:0}
  .bank {margin:2mm 0; break-inside:avoid}
  .bank .options,.listening .questions .options {display:block}
  .bank .options div {margin-bottom:1mm}
  .reading .p7 .bank .options,.listening .p3 .questions {display:flex; flex-wrap:wrap; gap:0 4mm}
  .listening .p1 .questions,.listening .p4 .questions,.listening .p3 .bank .options {
    display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); column-gap:5mm
  }
  .reading .p7 .questions .question,.listening .p2 .questions .question,.reading .p5 .questions .question {padding-block:.6mm}
  .listening .p3 .questions .question {padding:0; text-indent:0}
  .writing ul {display:flex; flex-wrap:wrap; column-gap:8mm}
  .writing-lines {display:flex; flex-direction:column; flex:1}
  .writing-lines div {flex:1; min-height:6mm; border-bottom:1px solid #aeb1b9}
  .speaking {font-size:10pt; line-height:1.28}
  .speaking h2 {margin-top:2.5mm}
  .photos {max-width:158mm; margin:auto; display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:2mm 4mm; break-inside:avoid}
  .photos figure {margin:0; font-size:9.5pt}
  .photo {aspect-ratio:2; background-size:cover; background-position:center; print-color-adjust:exact}
  .photo.quad {background-size:200% 200%}
  .q0 {background-position:0 0}.q1 {background-position:100% 0}
  .q2 {background-position:0 100%}.q3 {background-position:100% 100%}
  .spider {display:grid; grid-template-columns:1fr 1.1fr 1fr; gap:2mm; margin:2mm auto; text-align:center; align-items:center; break-inside:avoid}
  .spider figcaption,.spider .node {border:1px solid #625488; border-radius:5px; padding:2mm}
  .spider figcaption {grid-column:2; grid-row:1/3; font-weight:bold}
  .spider .n0 {grid-column:1; grid-row:1}.spider .n1 {grid-column:3; grid-row:1}
  .spider .n2 {grid-column:1; grid-row:2}.spider .n3 {grid-column:3; grid-row:2}.spider .n4 {grid-column:2; grid-row:3}
  .answer-key,.solutions,.corrected {font-size:10pt; line-height:1.3}
  .solutions .passage,.corrected .passage {line-height:1.35}
  .solutions .questions .question,.corrected .questions .question {padding-block:.6mm}
  .answer-key .card {margin-top:2mm}
  .answer-key .card:has(.key-grid) {display:flex; gap:4mm; break-inside:avoid}
  .answer-key .card:has(.key-grid) h3 {margin:0; flex:none; font-size:10pt}
  .corrected .answer-key p,.writing .card,.speaking .part,.key-grid {break-inside:avoid}
  .key-grid,.score-grid {display:flex; flex-wrap:wrap; gap:1mm 4mm}
  .key-grid div {min-width:10mm}
  .toolbar {position:sticky; top:0; background:#211b4a; color:white; padding:12px; display:flex; justify-content:center; gap:16px; align-items:center}
  .toolbar button {font:inherit; padding:8px 20px; cursor:pointer}
  @media print {
    .toolbar {display:none}
    .blank .writing .part {display:flex; flex-direction:column; min-height:235mm}
    .blank .writing .part+.part {min-height:260mm}
    .blank .reading .part,.listening .part,.solutions .speaking {break-inside:avoid}
    .blank .paper+.paper,.blank .writing .part+.part {break-before:page}
  }
  @media screen {
    body {max-width:210mm; margin:auto; padding:0 4mm 10mm}
    .cover,.paper {padding-top:5mm}
    .paper+.paper {margin-top:6mm; border-top:2px solid #34286b}
  }
  </style></head><body class="${mode}"><div class="toolbar"><span>Choose “Save as PDF” in the print dialog.</span><button onclick="window.print()">Print / Save PDF</button></div>${content}</body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-store', 'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'" } })
}
