import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { migrateMultiacademy } from './migrations'

export function initializePlatform(db: DatabaseSync, email: string, passwordHash: string) {
  if (db.prepare("SELECT 1 FROM sqlite_schema WHERE name='demo_installation'").get()) throw new Error('The former demo database cannot be used for the real platform.')
  migrateMultiacademy(db, () => {
    if (db.prepare('SELECT 1 FROM live_workspace').get()) throw new Error('The real platform is already configured.')
    if (db.prepare('SELECT 1 FROM runs WHERE id NOT IN (SELECT run_id FROM run_ownership) LIMIT 1').get()
      || db.prepare('SELECT 1 FROM media WHERE id NOT IN (SELECT media_id FROM personal_media) LIMIT 1').get()
      || db.prepare('SELECT 1 FROM usage WHERE id NOT IN (SELECT usage_id FROM personal_usage) LIMIT 1').get()) {
      throw new Error('Run the legacy migration to claim the existing records before enabling the platform.')
    }
    if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) throw new Error('The administrator email is already in use.')
    const now = new Date().toISOString()
    const id = randomUUID()
    db.prepare(`INSERT INTO users (id,email,first_name,last_name,role,password_hash,created_at)
      VALUES (?,?,'Platform','Administrator','SUPER_ADMIN',?,?)`).run(id, email, passwordHash, now)
    db.prepare("INSERT INTO user_preferences (user_id,value) VALUES (?,json_object('language','es'))").run(id)
    db.prepare("INSERT INTO audit_logs (id,actor_id,action,result,created_at) VALUES (?,?,'platform_initialized','completed',?)").run(randomUUID(), id, now)
    db.prepare('INSERT INTO live_workspace VALUES (1,?)').run(now)
  })
}
