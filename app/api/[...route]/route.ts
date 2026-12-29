import { deleteExam } from '../../../lib/delete-exam'
import { printable } from '../../../lib/print'
import { transfer } from '../../../lib/transfers'
import { features } from '../../../lib/features'
import { LEVEL_IDS } from '../../../lib/levels'
import { partsOnly } from '../../../lib/multiacademy/limits'
import { hasSavedKey, setApiKey } from '../../../lib/credentials'
import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { AppError, getUsage, PRICE_DATE, run, setBudget, toJson } from '../../../lib/db'
import { adminModels, catalogue, chooseModels, refreshAdminModels, refreshCatalogue, selectedModels, setAdminModels } from '../../../lib/models'
import { jobIds } from '../../../lib/catalogue'
import { aiUsable, hasKey } from '../../../lib/ai'
import { PAPERS, type Scope } from '../../../lib/exam'
import { openMedia, removeAttemptMedia } from '../../../lib/media'
import { markStudentWork, sendToTeacher, claimPlay, createRun, estimate, getAttempt, getAttemptRow, getRun, listRuns, resetExamAttempt, retryGrade, retryRun, reuseRun, reviseWriting, saveAttempt, skillProgress, startAttempt, submitAttempt } from '../../../lib/runs'
import { cleanupVoice, closeAttemptVoice, saveCandidateTurn, startVoice, voicePrompt, voiceReply } from '../../../lib/voice'
import { AuthenticationError } from '../../../lib/multiacademy/auth'
import { customerMessage, type Audience } from '../../../lib/customer-messages'
import { formerDemoDatabase, liveWorkspace, personalWorkspace, requirePersonalLibrary, requireSignedIn, requireWorkspaceOwner, sessionCookie, workspaceAuth } from '../../../lib/multiacademy/workspace'
import { withPractice, type PracticeContext } from '../../../lib/multiacademy/practice-context'
import { platformAcademies, platformChange, requirePlatformAdministrator } from '../../../lib/multiacademy/platform-admin'
import { academyAccounts, changeAccount } from '../../../lib/multiacademy/accounts'
import { adminInsights } from '../../../lib/multiacademy/insights'
import { billingStatus, creditInput, realSpend, saveAdminKey, saveCredit } from '../../../lib/multiacademy/openai-billing'
import { academyGroups, changeGroup, markInput, sendExam, sentList, sharedLibrary, studentAttempt, studentLibrary, studentRun, teacherAct, teacherOverview, teacherView } from '../../../lib/multiacademy/teaching'
import { markRead, notifications, teachersOf, teachingEnabled } from '../../../lib/multiacademy/relations'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Context = { params: Promise<{ route: string[] }> }
const paperType = z.enum(['reading', 'writing', 'listening', 'speaking'])
const scopeType = z.object({
  mode: z.enum(['exam', 'paper', 'exercise', 'review']),
  paper: paperType.optional(), part: z.number().int().min(1).max(7).optional(),
  focus: z.string().max(250).optional(),
}).superRefine((scope, context) => {
  const valid = scope.mode === 'exam' ? !scope.paper && !scope.part
    : scope.mode === 'paper' ? Boolean(scope.paper && scope.part === undefined)
    : Boolean(scope.paper && scope.part && scope.part <= PAPERS[scope.paper].parts.length)
  if (!valid) context.addIssue({ code: 'custom', message: 'Select a valid paper and part.' })
})
const draftType = z.object({ answers: z.record(z.string().max(100), z.string().max(9000)), marked: z.array(z.string().max(100)).max(150) })
const phaseType = z.string().regex(/^[1-4]-[0-9]$/)
const requestIdType = z.uuid()
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

function enforceLocal(request: NextRequest) {
  const host = request.headers.get('host') ?? ''
  if (!/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host)) throw new AppError(403, 'Open LevelReady using its local address.')
  const origin = request.headers.get('origin')
  if (origin && origin !== request.nextUrl.protocol + '//' + host) throw new AppError(403, 'This request origin is not allowed.')
  if (request.headers.get('sec-fetch-site') === 'cross-site') throw new AppError(403, 'This request origin is not allowed.')
}
async function body(request: NextRequest) {
  const raw = await request.text()
  if (raw.length > 700_000) throw new AppError(413, 'The request is too large.')
  return raw ? JSON.parse(raw) as unknown : {}
}

async function asset(request: NextRequest, id: string) {
  if (!z.uuid().safeParse(id).success) throw new AppError(404, 'File not found.')
  const { info, size, stream } = await openMedia(id)
  const headers: Record<string, string> = { 'Content-Type': info.mime, 'Cache-Control': 'private, no-store', 'Accept-Ranges': 'bytes' }
  const matcher = request.headers.get('range')?.match(/^bytes=(\d*)-(\d*)$/)
  if (size === 0) return new Response(null, { headers: { ...headers, 'Content-Length': '0' } })
  if (matcher && (matcher[1] || matcher[2])) {
    const start = matcher[1] ? Number(matcher[1]) : Math.max(0, size - Number(matcher[2]))
    const end = matcher[1] && matcher[2] ? Math.min(Number(matcher[2]), size - 1) : size - 1
    if (start > end || start >= size) return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': 'bytes */' + size } })
    headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size
    headers['Content-Length'] = String(end - start + 1)
    return new Response(stream(start, end), { status: 206, headers })
  }
  headers['Content-Length'] = String(size)
  return new Response(stream(0, size - 1), { headers })
}

/** Only the platform administrator, and a person running the app on their own computer, see technical detail. */
function audienceOf(request: NextRequest): Audience {
  if (!liveWorkspace() && !personalWorkspace()) return 'local'
  const user = workspaceAuth().session(request.cookies.get(sessionCookie)?.value ?? '')
  if (!user) return 'student'
  return user.role === 'SUPER_ADMIN' ? 'platform' : user.role === 'ACADEMY_ADMIN' ? 'academy' : user.role === 'TEACHER' ? 'teacher' : 'student'
}

function failed(error: unknown, request?: NextRequest) {
  if (error instanceof AppError || error instanceof AuthenticationError) {
    const code = error instanceof AppError ? error.code : 'authentication'
    const text = code === 'authentication' || !request ? error.message : customerMessage(error.message, error.status, code, audienceOf(request))
    return json({ error: text, code }, error.status)
  }
  if (error instanceof z.ZodError || error instanceof SyntaxError) return json({ error: 'Check your details and try again.' }, 400)
  console.error('[B2] Application error', error instanceof Error ? error.message : 'unexpected')
  return json({ error: 'The operation failed. Your previous progress is saved.' }, 500)
}

function workspaceAccess(request: NextRequest, entity: string): { restricted: boolean; context?: PracticeContext; teacher?: boolean } {
  const live = liveWorkspace()
  const workspace = personalWorkspace()
  if (!live && !workspace) return { restricted: false }
  if (request.method !== 'GET' && !request.headers.get('origin')) throw new AppError(403, 'This request origin is not allowed.')
  const token = request.cookies.get(sessionCookie)?.value ?? ''
  const user = !live && workspace ? requireWorkspaceOwner(workspace, token) : requireSignedIn(token)
  if (['models', 'api-key', 'budget', 'transfer'].includes(entity)) throw new AppError(403, 'This feature requires platform administration.')
  if (!user.academyId || (user.role !== 'STUDENT' && user.role !== 'TEACHER')) throw new AppError(403, 'This account does not have a practice library.')
  if (!live && workspace) requirePersonalLibrary(workspace)
  // The default exam level comes from the signed-in account. Only a teacher may choose another per exam.
  return { restricted: true, teacher: user.role === 'TEACHER', context: live ? { userId: user.id, academyId: user.academyId, level: user.level } : undefined }
}

async function workspaceSession(request: NextRequest, action?: string) {
  const live = liveWorkspace()
  const workspace = live ? undefined : personalWorkspace()
  if (!workspace && !live) throw new AppError(404, 'Route not found.')
  if (!request.headers.get('origin')) throw new AppError(403, 'This request origin is not allowed.')
  const auth = workspaceAuth()
  const cookie = { httpOnly: true, secure: request.nextUrl.protocol === 'https:', sameSite: 'strict' as const, path: '/' }
  const token = request.cookies.get(sessionCookie)?.value ?? ''
  if (action === 'sign-in') {
    const input = z.object({ email: z.email().max(254), password: z.string().max(1024), remember: z.boolean() }).parse(await body(request))
    const session = await auth.signIn(input.email, input.password, input.remember, workspace?.owner_id)
    if (token) auth.signOut(token)
    const response = json({ signedIn: true })
    response.cookies.set(sessionCookie, session.token, { ...cookie, expires: new Date(session.expiresAt) })
    return response
  }
  if (action === 'change-password') {
    const user = workspace ? requireWorkspaceOwner(workspace, token, true) : requireSignedIn(token, true)
    const input = z.object({ currentPassword: z.string().max(1024), newPassword: z.string().min(8).max(1024) }).parse(await body(request))
    const session = await auth.changePassword(user.id, input.currentPassword, input.newPassword)
    const response = json({ signedIn: true })
    response.cookies.set(sessionCookie, session.token, { ...cookie, expires: new Date(session.expiresAt) })
    return response
  } else if (action === 'sign-out') auth.signOut(token)
  else throw new AppError(404, 'Route not found.')
  const response = json({ signedIn: false })
  response.cookies.set(sessionCookie, '', { ...cookie, maxAge: 0 })
  return response
}

async function teachingRequest(request: NextRequest, entity: string, id?: string, action?: string) {
  if (!liveWorkspace()) throw new AppError(404, 'Route not found.')
  if (request.method !== 'GET' && !request.headers.get('origin')) throw new AppError(403, 'This request origin is not allowed.')
  const user = requireSignedIn(request.cookies.get(sessionCookie)?.value ?? '')
  if (entity === 'notifications') {
    if (request.method === 'GET') return json(notifications(user.id))
    const input = z.object({ id: z.string().max(100).optional() }).parse(await body(request))
    markRead(user.id, input.id)
    return json(notifications(user.id))
  }
  // Teachers: everything below is theirs.
  if (request.method === 'GET' && !id) return json(teacherOverview(user))
  if (request.method === 'GET' && id === 'sent') return json(sentList(user))
  if (request.method === 'GET' && id === 'library') return json(sharedLibrary(user))
  if (request.method === 'GET' && id && action === 'runs') return json(studentLibrary(user, id))
  // /api/teaching/<student>/run/<id>   /api/teaching/<student>/attempt/<id>   /api/teaching/<student>/mark/<attempt>
  const parts = request.nextUrl.pathname.split('/').filter(Boolean)
  if (request.method === 'GET' && id && action === 'run' && parts[4]) return json(studentRun(user, id, parts[4]))
  if (request.method === 'GET' && id && action === 'attempt' && parts[4]) return json(studentAttempt(user, id, parts[4]))
  // Recordings and images belong to the student, so the teacher opens them through the student.
  if (request.method === 'GET' && id && action === 'assets' && parts[4]) return await teacherView(user, id, () => asset(request, parts[4]))
  if (request.method === 'POST' && id === 'send') return json(await sendExam(user, await body(request)))
  if (request.method === 'POST' && id && action === 'mark' && parts[4]) {
    const input = markInput.parse(await body(request))
    return json(await teacherAct(user, id, () => markStudentWork(parts[4], input)))
  }
  throw new AppError(404, 'Route not found.')
}

async function adminRequest(request: NextRequest, entity: string) {
  if (!liveWorkspace()) throw new AppError(404, 'Route not found.')
  if (request.method !== 'GET' && !request.headers.get('origin')) throw new AppError(403, 'This request origin is not allowed.')
  const payload = request.method === 'POST' ? await body(request) : undefined
  const user = requireSignedIn(request.cookies.get(sessionCookie)?.value ?? '')
  if (entity === 'platform') {
    const month = request.nextUrl.searchParams.get('month')
    if (request.method === 'GET') return json(platformAcademies(user, month))
    if (request.method === 'POST') {
      const updated = await platformChange(user, payload, month)
      return json({ ...platformAcademies(user, updated.month), academyId: updated.academyId })
    }
  }
  if (entity === 'insights' && request.method === 'GET') {
    const academy = request.nextUrl.searchParams.get('academy')
    return json(adminInsights(user, request.nextUrl.searchParams.get('month'), academy))
  }
  if (entity === 'admin-models') {
    requirePlatformAdministrator(user)
    if (request.method === 'GET') return json(adminModels())
    const input = z.discriminatedUnion('action', [
      z.object({ action: z.literal('save'), academyId: z.string().min(1).max(100).nullable(),
        changes: z.partialRecord(z.enum(jobIds), z.string().min(1).max(100).nullable()) }),
      z.object({ action: z.literal('refresh'), academyId: z.string().min(1).max(100) }),
    ]).parse(payload)
    if (input.action === 'refresh') return json(await refreshAdminModels(input.academyId))
    return json(setAdminModels(input.academyId, input.changes))
  }
  if (entity === 'openai-billing') {
    requirePlatformAdministrator(user)
    if (request.method === 'GET') {
      if (request.nextUrl.searchParams.get('live') === '1') return json({ ...billingStatus(), live: await realSpend() })
      return json(billingStatus())
    }
    const input = z.discriminatedUnion('action', [
      z.object({ action: z.literal('key'), key: z.string().max(600).nullable() }),
      z.object({ action: z.literal('credit') }).extend(creditInput.shape),
    ]).parse(payload)
    if (input.action === 'key') return json(saveAdminKey(input.key))
    return json(saveCredit(input))
  }
  if (entity === 'groups') {
    const academy = request.nextUrl.searchParams.get('academy')
    if (request.method === 'GET') return json(academyGroups(user, academy))
    return json(changeGroup(user, payload, academy))
  }
  if (entity === 'accounts') {
    if (request.method === 'GET') return json(academyAccounts(user))
    if (request.method === 'POST') return json(await changeAccount(user, payload))
  }
  throw new AppError(404, 'Route not found.')
}

export async function GET(request: NextRequest, { params }: Context) {
  try {
    enforceLocal(request)
    const [entity, id] = (await params).route
    if (entity === 'status' && !id) return json({ app: 'LevelReady' })
    if (formerDemoDatabase() || entity === 'demo') throw new AppError(404, 'Route not found.')
    if (['platform', 'accounts', 'insights', 'admin-models', 'groups', 'openai-billing'].includes(entity) && !id) return await adminRequest(request, entity)
    if (['teaching', 'notifications'].includes(entity)) return await teachingRequest(request, entity, id, (await params).route[2])
    const access = workspaceAccess(request, entity)
    return await withPractice(access.context, async () => {
      if (entity === 'print' && id) return printable(id, request.nextUrl.searchParams.get('mode') ?? 'blank')
      if (entity === 'models') return json(catalogue())
      if (entity === 'studio-status') {
        cleanupVoice()
        if (access.restricted) {
          const canSendToTeacher = !!access.context && !access.teacher && teachingEnabled() && teachersOf(access.context.userId).length > 0
          return json({ ai: aiUsable(), partsOnly: partsOnly(), canSendToTeacher })
        }
        return json({ app: 'LevelReady', ai: hasKey(), savedKey: hasSavedKey(), usage: getUsage(), pricesAsOf: PRICE_DATE, models: selectedModels() })
      }
      if (entity === 'runs') return json(id ? getRun(id) : listRuns())
      if (entity === 'attempts' && id) return json(getAttempt(id))
      if (entity === 'progress') return json(skillProgress())
      if (entity === 'assets' && id) return await asset(request, id)
      throw new AppError(404, 'Route not found.')
    })
  } catch (error) { return failed(error, request) }
}

export async function POST(request: NextRequest, { params }: Context) {
  try {
    enforceLocal(request)
    const [entity, id, action] = (await params).route
    if (formerDemoDatabase() || entity === 'demo') throw new AppError(404, 'Route not found.')
    if (entity === 'workspace-session' && !action) return await workspaceSession(request, id)
    if (['platform', 'accounts', 'insights', 'admin-models', 'groups', 'openai-billing'].includes(entity) && !id) return await adminRequest(request, entity)
    if (['teaching', 'notifications'].includes(entity)) return await teachingRequest(request, entity, id, action)
    const access = workspaceAccess(request, entity)
    return await withPractice(access.context, async () => {
      if (entity === 'transfer' && id) {
        if (!features.transfer) throw new AppError(404, 'Route not found.')
        return await transfer(request, id)
      }
      if (entity === 'models' && id === 'refresh') return json(await refreshCatalogue())
      if (entity === 'models' && !id) {
        const changes = z.partialRecord(z.enum(jobIds), z.string().min(1).max(100)).parse(await body(request))
        return json(chooseModels(changes))
      }
      if (entity === 'runs' && !id) {
        const input = z.object({ scope: scopeType, source: z.enum(['demo', 'ai']), level: z.enum(LEVEL_IDS).optional() }).parse(await body(request))
        // A teacher teaches classes at several levels, so they choose the level of each exam they make.
        // A student always practises the level their academy gave them, whatever the request says.
        const level = access.teacher && input.level ? input.level : access.context?.level
        return json(createRun(input.scope, input.source, level), 201)
      }
      if (entity === 'estimate') {
        if (access.restricted) throw new AppError(403, 'This feature requires platform administration.')
        const scope = scopeType.parse(await body(request))
        return json({ generation: estimate(scope), usage: getUsage() })
      }
      if (entity === 'api-key') {
        if (!request.headers.get('content-type')?.startsWith('application/json')) throw new AppError(415, 'Expected JSON.')
        const { key } = z.object({ key: z.string().max(600).nullable() }).parse(await body(request))
        setApiKey(key)
        return json({ ai: hasKey(), savedKey: hasSavedKey() })
      }
      if (entity === 'budget') {
        const { amount } = z.object({ amount: z.number().min(0).max(1000) }).parse(await body(request))
        setBudget(amount)
        return json(getUsage())
      }
      if (entity === 'runs' && id) {
        if (action === 'retry') {
          const { paper, part } = z.object({ paper: paperType, part: z.number().int().min(1).max(7) }).strict().parse(await body(request))
          return json(retryRun(id, paper, part))
        }
        if (action === 'start') {
          const { paper, timed } = z.object({ paper: paperType, timed: z.boolean() }).parse(await body(request))
          return json(startAttempt(id, paper, timed))
        }
        if (action === 'reuse') {
          const { scope } = z.object({ scope: scopeType.optional() }).parse(await body(request))
          return json(reuseRun(id, scope as Scope | undefined), 201)
        }
      }
      if (entity === 'attempts' && id) {
        if (action === 'reset') {
          const { part } = z.object({ part: z.number().int().min(1).max(7).optional() }).strict().parse(await body(request))
          return json(resetExamAttempt(id, part), 201)
        }
        if (action === 'play') {
          const { part, question } = z.object({ part: z.number().int().min(1).max(4), question: z.number().int().min(1).max(30) }).parse(await body(request))
          return json(claimPlay(id, part, question))
        }
        if (action === 'save') {
          const { answers, marked } = draftType.parse(await body(request))
          return json(saveAttempt(id, answers, marked))
        }
        if (action === 'submit') {
          const input = draftType.extend({ aiMarking: z.boolean().optional() }).parse(await body(request))
          const response = submitAttempt(id, input.answers, input.marked, input.aiMarking)
          if (response.paper === 'speaking') void closeAttemptVoice(id).catch(() => undefined)
          return json(response)
        }
        if (action === 'mark-ai') {
          if (!aiUsable()) throw new AppError(403, 'AI is unavailable for your account or academy.', 'credential')
          const attempt = getAttempt(id)
          if (attempt.state !== 'graded' || attempt.source !== 'demo' || !attempt.report?.sample) throw new AppError(409, 'Choose a saved sample report.')
          return json(submitAttempt(id, undefined, [], true))
        }
        if (action === 'send-to-teacher') return json(sendToTeacher(id))
        if (action === 'retry') return json(retryGrade(id))
        if (action === 'revise') {
          const { part } = z.object({ part: z.number().int().min(1).max(2) }).parse(await body(request))
          return json(reviseWriting(id, part, false), 201)
        }
        if (action === 'speech-prompt') {
          const { phase } = z.object({ phase: phaseType }).parse(await body(request))
          return json(await voicePrompt(id, phase))
        }
        if (action === 'speech-reply') {
          const { phase, requestId } = z.object({ phase: phaseType, requestId: requestIdType }).parse(await body(request))
          return json(await voiceReply(id, phase, requestId))
        }
        if (action === 'speech-turn') {
          const form = await request.formData()
          const file = form.get('audio')
          if (!(file instanceof File)) throw new AppError(400, 'The recording is missing.')
          return json(await saveCandidateTurn(id, phaseType.parse(form.get('phase')), requestIdType.parse(form.get('requestId')), file, z.coerce.number().min(0).max(145).parse(form.get('duration')), z.coerce.number().int().parse(form.get('at'))))
        }
        if (action === 'realtime') {
          const { phase, sdp } = z.object({ phase: phaseType, sdp: z.string().min(20).max(24_000) }).parse(await body(request))
          return json(await startVoice(id, phase, sdp))
        }
        if (action === 'close-voice') {
          await closeAttemptVoice(id)
          return json({ closed: true })
        }
      }
      throw new AppError(404, 'Route not found.')
    })
  } catch (error) { return failed(error, request) }
}

export async function DELETE(request: NextRequest, { params }: Context) {
  try {
    enforceLocal(request)
    const [entity, id, action] = (await params).route
    if (formerDemoDatabase() || entity === 'demo') throw new AppError(404, 'Route not found.')
    const access = workspaceAccess(request, entity)
    return await withPractice(access.context, async () => {
      if (entity === 'runs' && id && action === undefined) return json(await deleteExam(id))
      if (entity !== 'attempts' || !id || action !== 'recordings') throw new AppError(404, 'Route not found.')
      const row = getAttemptRow(id)
      if (row.state === 'active' || row.state === 'grading') throw new AppError(409, 'Submit your answers and wait for marking to finish.')
      await closeAttemptVoice(id)
      await removeAttemptMedia(id)
      if (row.report) {
        const report = JSON.parse(row.report)
        delete report.turns
        run('UPDATE attempts SET report = ? WHERE id = ?', toJson(report), id)
      }
      return json(getAttempt(id))
    })
  } catch (error) { return failed(error, request) }
}
