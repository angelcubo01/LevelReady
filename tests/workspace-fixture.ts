if (!process.env.B2_DATA_DIR) throw new Error("Missing test directory")
const { database } = await import('../lib/db')
const { initializePlatform } = await import('../lib/multiacademy/platform-installation')
const { hashPassword } = await import('../lib/multiacademy/auth')
const { platformChange } = await import('../lib/multiacademy/platform-admin')
const { changeAccount } = await import('../lib/multiacademy/accounts')
const { changeGroup } = await import('../lib/multiacademy/teaching')
const { withPractice } = await import('../lib/multiacademy/practice-context')
const { createRun } = await import('../lib/runs')
const { workspaceAuth } = await import('../lib/multiacademy/workspace')
const password = process.argv[2]
const db = database()
initializePlatform(db, 'root@example.test', await hashPassword(password))
const root = (await workspaceAuth().signIn('root@example.test', password, false)).user
const { academyId } = await platformChange(root, {
  action: 'create', code: 'NORTH', name: 'North Academy', contactEmail: 'info@example.test',
  country: 'ES', phone: '', address: '', notes: '', monthlyBudgetCents: 500, administrator: null,
})
for (const role of ['ACADEMY_ADMIN', 'TEACHER', 'STUDENT']) {
  await changeAccount(root, { action: 'create', academyId, role, firstName: 'Alex', lastName: role,
    email: role.toLowerCase() + '@example.test', level: 'b2' })
}
db.prepare('UPDATE users SET password_hash=?,must_change_password=0').run(await hashPassword(password))
const id = (role: string) => String(db.prepare('SELECT id FROM users WHERE role=?').get(role)!.id)
changeGroup(root, { action: 'create', name: 'B2 Evening', teacherIds: [id('TEACHER')], studentIds: [id('STUDENT')] }, academyId)
const material = withPractice({ userId: id('TEACHER'), academyId }, () => createRun({ mode: 'exam' }, 'demo'))
db.prepare("UPDATE runs SET source='ai' WHERE id=?").run(material.id)
db.close()
export {}
