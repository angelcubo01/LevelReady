import type { DatabaseSync } from 'node:sqlite'

/** These migrations are deliberately opt-in until the legacy routes enforce ownership. */
const migrations = [
  {
    version: 1,
    sql: `
      CREATE TABLE academies (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, code TEXT NOT NULL COLLATE NOCASE UNIQUE,
        contact_email TEXT NOT NULL, phone TEXT, address TEXT, country TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), created_at TEXT NOT NULL,
        monthly_budget_micros INTEGER NOT NULL DEFAULT 0 CHECK(monthly_budget_micros >= 0),
        max_teachers INTEGER NOT NULL DEFAULT 0 CHECK(max_teachers >= 0),
        max_students INTEGER NOT NULL DEFAULT 0 CHECK(max_students >= 0),
        max_monthly_exams INTEGER NOT NULL DEFAULT 0 CHECK(max_monthly_exams >= 0),
        default_monthly_exams INTEGER NOT NULL DEFAULT 0 CHECK(default_monthly_exams >= 0),
        notes TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE users (
        id TEXT PRIMARY KEY, academy_id TEXT REFERENCES academies(id),
        email TEXT NOT NULL COLLATE NOCASE UNIQUE, first_name TEXT NOT NULL, last_name TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('SUPER_ADMIN','ACADEMY_ADMIN','TEACHER','STUDENT')),
        password_hash TEXT NOT NULL, must_change_password INTEGER NOT NULL DEFAULT 1 CHECK(must_change_password IN (0,1)),
        active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), created_at TEXT NOT NULL, last_login_at TEXT,
        CHECK((role = 'SUPER_ADMIN' AND academy_id IS NULL) OR (role <> 'SUPER_ADMIN' AND academy_id IS NOT NULL)),
        UNIQUE(id, academy_id)
      );
      CREATE INDEX users_academy_role ON users(academy_id, role, active);
      CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, CHECK(expires_at > created_at)
      );
      CREATE INDEX sessions_user ON sessions(user_id);
      CREATE TABLE login_attempts (email TEXT NOT NULL COLLATE NOCASE, at INTEGER NOT NULL);
      CREATE INDEX login_attempts_email_time ON login_attempts(email, at);
      CREATE TABLE user_preferences (
        user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, value TEXT NOT NULL DEFAULT '{}'
      );
      CREATE TABLE academy_groups (
        id TEXT PRIMARY KEY, academy_id TEXT NOT NULL REFERENCES academies(id),
        name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', academic_year TEXT NOT NULL DEFAULT '',
        level TEXT NOT NULL DEFAULT '', starts_at TEXT, ends_at TEXT,
        active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), monthly_exam_limit INTEGER CHECK(monthly_exam_limit >= 0),
        UNIQUE(id, academy_id)
      );
      CREATE TABLE group_members (
        academy_id TEXT NOT NULL, group_id TEXT NOT NULL, user_id TEXT NOT NULL,
        PRIMARY KEY(group_id, user_id),
        FOREIGN KEY(group_id, academy_id) REFERENCES academy_groups(id, academy_id) ON DELETE CASCADE,
        FOREIGN KEY(user_id, academy_id) REFERENCES users(id, academy_id) ON DELETE CASCADE
      );
      CREATE TRIGGER group_member_role BEFORE INSERT ON group_members
      WHEN (SELECT role FROM users WHERE id=NEW.user_id) NOT IN ('TEACHER','STUDENT')
      BEGIN SELECT RAISE(ABORT, 'group members must be teachers or students'); END;
      CREATE TABLE notifications (
        id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), message TEXT NOT NULL,
        created_at TEXT NOT NULL, read_at TEXT
      );
      CREATE INDEX notifications_recipient ON notifications(user_id, read_at, created_at);
      CREATE TABLE audit_logs (
        id TEXT PRIMARY KEY, actor_id TEXT REFERENCES users(id), academy_id TEXT REFERENCES academies(id),
        action TEXT NOT NULL, result TEXT NOT NULL, created_at TEXT NOT NULL
      );
    `,
  },
  {
    version: 2,
    sql: `
      CREATE TABLE api_credentials (
        id TEXT PRIMARY KEY, encrypted_value BLOB NOT NULL, last_four TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), updated_at TEXT NOT NULL
      );
      CREATE TABLE academy_settings (
        academy_id TEXT PRIMARY KEY REFERENCES academies(id), credential_id TEXT REFERENCES api_credentials(id),
        settings_json TEXT NOT NULL DEFAULT '{}'
      );
      CREATE TABLE budget_limits (
        academy_id TEXT NOT NULL, user_id TEXT NOT NULL, month_limit_micros INTEGER NOT NULL CHECK(month_limit_micros >= 0),
        PRIMARY KEY(academy_id, user_id), FOREIGN KEY(user_id, academy_id) REFERENCES users(id, academy_id)
      );
      CREATE TABLE exam_quotas (
        academy_id TEXT NOT NULL, user_id TEXT NOT NULL, monthly_limit INTEGER NOT NULL CHECK(monthly_limit >= 0),
        PRIMARY KEY(academy_id, user_id), FOREIGN KEY(user_id, academy_id) REFERENCES users(id, academy_id)
      );
      CREATE TABLE quota_usage (
        id TEXT PRIMARY KEY, academy_id TEXT NOT NULL, user_id TEXT NOT NULL, month TEXT NOT NULL,
        request_id TEXT NOT NULL UNIQUE, state TEXT NOT NULL CHECK(state IN ('reserved','consumed','released')),
        created_at TEXT NOT NULL, FOREIGN KEY(user_id, academy_id) REFERENCES users(id, academy_id)
      );
      CREATE INDEX quota_usage_month ON quota_usage(academy_id, user_id, month, state);
      CREATE TABLE run_ownership (
        run_id TEXT PRIMARY KEY REFERENCES runs(id), academy_id TEXT NOT NULL,
        user_id TEXT NOT NULL, FOREIGN KEY(user_id, academy_id) REFERENCES users(id, academy_id),
        UNIQUE(run_id, academy_id)
      );
      CREATE TABLE assignments (
        id TEXT PRIMARY KEY, academy_id TEXT NOT NULL, teacher_id TEXT NOT NULL, run_id TEXT NOT NULL,
        title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', publish_at TEXT, due_at TEXT,
        max_attempts INTEGER NOT NULL CHECK(max_attempts > 0), timed INTEGER NOT NULL CHECK(timed IN (0,1)),
        allow_late INTEGER NOT NULL CHECK(allow_late IN (0,1)), result_policy TEXT NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('draft','scheduled','published','closed')),
        FOREIGN KEY(teacher_id, academy_id) REFERENCES users(id, academy_id),
        FOREIGN KEY(run_id, academy_id) REFERENCES run_ownership(run_id, academy_id), UNIQUE(id, academy_id)
      );
      CREATE TABLE assignment_recipients (
        assignment_id TEXT NOT NULL, academy_id TEXT NOT NULL, student_id TEXT NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('assigned','in_progress','submitted','graded')),
        PRIMARY KEY(assignment_id, student_id),
        FOREIGN KEY(assignment_id, academy_id) REFERENCES assignments(id, academy_id),
        FOREIGN KEY(student_id, academy_id) REFERENCES users(id, academy_id)
      );
      CREATE TABLE teacher_feedback (
        id TEXT PRIMARY KEY, assignment_id TEXT NOT NULL, student_id TEXT NOT NULL,
        teacher_id TEXT NOT NULL REFERENCES users(id), part TEXT, message TEXT NOT NULL,
        created_at TEXT NOT NULL, published_at TEXT,
        FOREIGN KEY(assignment_id, student_id) REFERENCES assignment_recipients(assignment_id, student_id)
      );
    `,
  },
  {
    version: 3,
    sql: `
      CREATE TRIGGER revoke_sessions_user_state AFTER UPDATE OF active, password_hash ON users
      WHEN NEW.active = 0 OR NEW.password_hash <> OLD.password_hash
      BEGIN DELETE FROM sessions WHERE user_id = NEW.id; END;
      CREATE TRIGGER revoke_sessions_academy_state AFTER UPDATE OF active ON academies
      WHEN NEW.active = 0
      BEGIN DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE academy_id = NEW.id); END;
      CREATE TRIGGER group_member_role_update BEFORE UPDATE OF user_id ON group_members
      WHEN (SELECT role FROM users WHERE id=NEW.user_id) NOT IN ('TEACHER','STUDENT')
      BEGIN SELECT RAISE(ABORT, 'group members must be teachers or students'); END;
      CREATE TRIGGER group_member_user_role BEFORE UPDATE OF role ON users
      WHEN NEW.role NOT IN ('TEACHER','STUDENT') AND EXISTS (SELECT 1 FROM group_members WHERE user_id=NEW.id)
      BEGIN SELECT RAISE(ABORT, 'remove group memberships before changing role'); END;
    `,
  },
  {
    version: 4,
    sql: `
      CREATE TABLE personal_workspace (
        singleton INTEGER PRIMARY KEY CHECK(singleton=1),
        academy_id TEXT NOT NULL, owner_id TEXT NOT NULL, migrated_at TEXT NOT NULL,
        FOREIGN KEY(owner_id, academy_id) REFERENCES users(id, academy_id)
      );
      CREATE TABLE personal_media (
        media_id TEXT PRIMARY KEY REFERENCES media(id) ON DELETE CASCADE,
        academy_id TEXT NOT NULL, user_id TEXT NOT NULL,
        FOREIGN KEY(user_id, academy_id) REFERENCES users(id, academy_id)
      );
      CREATE TABLE personal_usage (
        usage_id TEXT PRIMARY KEY REFERENCES usage(id) ON DELETE CASCADE,
        academy_id TEXT NOT NULL, user_id TEXT NOT NULL,
        FOREIGN KEY(user_id, academy_id) REFERENCES users(id, academy_id)
      );
      CREATE TRIGGER personal_run_insert AFTER INSERT ON runs BEGIN
        INSERT INTO run_ownership (run_id, academy_id, user_id)
        SELECT NEW.id, academy_id, owner_id FROM personal_workspace;
      END;
      CREATE TRIGGER personal_run_delete BEFORE DELETE ON runs BEGIN
        DELETE FROM run_ownership WHERE run_id=OLD.id
          AND EXISTS (SELECT 1 FROM personal_workspace WHERE owner_id=user_id AND academy_id=run_ownership.academy_id);
      END;
      CREATE TRIGGER personal_media_insert AFTER INSERT ON media BEGIN
        INSERT INTO personal_media (media_id, academy_id, user_id)
        SELECT NEW.id, academy_id, owner_id FROM personal_workspace;
      END;
      CREATE TRIGGER personal_usage_insert AFTER INSERT ON usage BEGIN
        INSERT INTO personal_usage (usage_id, academy_id, user_id)
        SELECT NEW.id, academy_id, owner_id FROM personal_workspace;
      END;
    `,
  },
  {
    version: 5,
    sql: `
      ALTER TABLE academy_settings ADD COLUMN api_enabled INTEGER NOT NULL DEFAULT 1 CHECK(api_enabled IN (0,1));
      CREATE TABLE academy_expenses (
        id TEXT PRIMARY KEY, academy_id TEXT NOT NULL REFERENCES academies(id),
        amount_micros INTEGER NOT NULL CHECK(amount_micros > 0),
        expense_date TEXT NOT NULL, description TEXT NOT NULL,
        actor_id TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, voided_at TEXT
      );
      CREATE INDEX academy_expenses_date ON academy_expenses(academy_id,expense_date);
    `,
  },
  {
    version: 6,
    sql: `
      CREATE TABLE live_workspace (singleton INTEGER PRIMARY KEY CHECK(singleton=1), created_at TEXT NOT NULL);
      CREATE INDEX run_ownership_user ON run_ownership(user_id,academy_id);
      CREATE INDEX usage_ownership_academy ON personal_usage(academy_id,usage_id);
      DROP TRIGGER personal_run_insert;
      DROP TRIGGER personal_run_delete;
      DROP TRIGGER personal_media_insert;
      DROP TRIGGER personal_usage_insert;
      CREATE TRIGGER own_run AFTER INSERT ON runs BEGIN
        SELECT RAISE(ABORT,'Owner required for exam') WHERE EXISTS (SELECT 1 FROM live_workspace) AND practice_user() IS NULL;
        INSERT INTO run_ownership
          SELECT NEW.id,practice_academy(),practice_user() WHERE practice_user() IS NOT NULL
          UNION ALL SELECT NEW.id,academy_id,owner_id FROM personal_workspace WHERE practice_user() IS NULL;
      END;
      CREATE TRIGGER own_media AFTER INSERT ON media BEGIN
        SELECT RAISE(ABORT,'Owner required for media') WHERE EXISTS (SELECT 1 FROM live_workspace) AND practice_user() IS NULL;
        INSERT INTO personal_media
          SELECT NEW.id,practice_academy(),practice_user() WHERE practice_user() IS NOT NULL
          UNION ALL SELECT NEW.id,academy_id,owner_id FROM personal_workspace WHERE practice_user() IS NULL;
      END;
      CREATE TRIGGER own_usage AFTER INSERT ON usage BEGIN
        SELECT RAISE(ABORT,'Owner required for usage') WHERE EXISTS (SELECT 1 FROM live_workspace) AND practice_user() IS NULL;
        INSERT INTO personal_usage
          SELECT NEW.id,practice_academy(),practice_user() WHERE practice_user() IS NOT NULL
          UNION ALL SELECT NEW.id,academy_id,owner_id FROM personal_workspace WHERE practice_user() IS NULL;
      END;
      CREATE TRIGGER drop_run_ownership BEFORE DELETE ON runs BEGIN
        SELECT RAISE(ABORT,'Owner required to delete exam') WHERE EXISTS (SELECT 1 FROM live_workspace)
          AND NOT EXISTS (SELECT 1 FROM run_ownership WHERE run_id=OLD.id AND user_id=practice_user() AND academy_id=practice_academy());
        DELETE FROM run_ownership WHERE run_id=OLD.id;
      END;
    `,
  },
  {
    version: 7,
    sql: `
      -- Per-user AI block, set by an academy or platform administrator.
      ALTER TABLE users ADD COLUMN ai_blocked INTEGER NOT NULL DEFAULT 0 CHECK(ai_blocked IN (0,1));
      ALTER TABLE notifications ADD COLUMN link TEXT;
      -- An exam a teacher sent: the student owns an independent copy. The policy decides
      -- whether Writing and Speaking go to the teacher or follow the normal AI marking.
      CREATE TABLE sent_exams (
        id TEXT PRIMARY KEY, academy_id TEXT NOT NULL, student_id TEXT NOT NULL,
        teacher_id TEXT, teacher_name TEXT NOT NULL,
        run_id TEXT NOT NULL UNIQUE REFERENCES runs(id) ON DELETE CASCADE,
        title TEXT NOT NULL, due_at TEXT, sent_at TEXT NOT NULL,
        policy TEXT NOT NULL CHECK(policy IN ('auto','teacher')),
        FOREIGN KEY(student_id, academy_id) REFERENCES users(id, academy_id) ON DELETE CASCADE
      );
      CREATE INDEX sent_exams_student ON sent_exams(student_id);
      -- Which teacher may see which student: they share an active group.
      CREATE VIEW teacher_students AS
        SELECT DISTINCT t.user_id AS teacher_id, s.user_id AS student_id, t.academy_id AS academy_id
        FROM group_members t
        JOIN users tu ON tu.id=t.user_id AND tu.role='TEACHER' AND tu.active=1
        JOIN academy_groups g ON g.id=t.group_id AND g.active=1
        JOIN group_members s ON s.group_id=t.group_id
        JOIN users su ON su.id=s.user_id AND su.role='STUDENT' AND su.active=1;
      -- Writing and Speaking work that a student sent to a teacher for marking.
      CREATE TABLE teacher_reviews (
        attempt_id TEXT PRIMARY KEY REFERENCES attempts(id) ON DELETE CASCADE,
        academy_id TEXT NOT NULL, student_id TEXT NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('pending','reviewed')),
        sent_at TEXT NOT NULL, reviewed_by TEXT, reviewed_at TEXT,
        FOREIGN KEY(student_id, academy_id) REFERENCES users(id, academy_id) ON DELETE CASCADE
      );
      CREATE INDEX teacher_reviews_student ON teacher_reviews(student_id, state);
      -- Spending must outlive the person who caused it, so usage stops pointing at a user row.
      DROP TRIGGER own_usage;
      CREATE TABLE personal_usage_next (
        usage_id TEXT PRIMARY KEY REFERENCES usage(id) ON DELETE CASCADE,
        academy_id TEXT NOT NULL REFERENCES academies(id), user_id TEXT
      );
      INSERT INTO personal_usage_next SELECT usage_id, academy_id, user_id FROM personal_usage;
      DROP TABLE personal_usage;
      ALTER TABLE personal_usage_next RENAME TO personal_usage;
      CREATE INDEX usage_ownership_academy ON personal_usage(academy_id,usage_id);
      -- When a teacher marks a student's work, the cost belongs to the teacher.
      CREATE TRIGGER own_usage AFTER INSERT ON usage BEGIN
        SELECT RAISE(ABORT,'Owner required for usage') WHERE EXISTS (SELECT 1 FROM live_workspace) AND practice_user() IS NULL;
        INSERT INTO personal_usage
          SELECT NEW.id,practice_academy(),practice_actor() WHERE practice_user() IS NOT NULL
          UNION ALL SELECT NEW.id,academy_id,owner_id FROM personal_workspace WHERE practice_user() IS NULL;
      END;
    `,
  },
  {
    version: 8,
    // Each student and teacher takes one exam level. Existing accounts are B2, so nothing
    // changes for them. runs.level is added by lib/db.ts, because single-user installations
    // without a platform need it too.
    sql: `
      ALTER TABLE users ADD COLUMN level TEXT NOT NULL DEFAULT 'b2' CHECK(level IN ('b1','b2','c1'));
    `,
  },
  {
    version: 9,
    sql: `
      -- An administrator can limit a learner to single parts: they cannot create full exams.
      -- Exams a teacher sends them are unaffected.
      ALTER TABLE users ADD COLUMN parts_only INTEGER NOT NULL DEFAULT 0 CHECK(parts_only IN (0,1));
    `,
  },
  {
    version: 10,
    sql: `
      -- The shared library: a permanent copy of every finished AI exam or exercise, from every academy.
      -- It records what the material is, never who made it, and does not depend on the original
      -- exam or its author still existing.
      CREATE TABLE library_exams (
        id TEXT PRIMARY KEY, number INTEGER NOT NULL UNIQUE, level TEXT NOT NULL CHECK(level IN ('b1','b2','c1')),
        scope TEXT NOT NULL, origin_run_id TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL
      );
      CREATE TABLE library_units (
        library_id TEXT NOT NULL REFERENCES library_exams(id) ON DELETE CASCADE,
        paper TEXT NOT NULL, part INTEGER NOT NULL, content TEXT NOT NULL,
        PRIMARY KEY(library_id, paper, part)
      );
      CREATE INDEX library_units_part ON library_units(paper, part);
      -- Recordings and images of library material. Their files belong to nobody, so deleting a person keeps them.
      CREATE TABLE library_assets (id TEXT PRIMARY KEY, mime TEXT NOT NULL, duration REAL NOT NULL, segments TEXT NOT NULL);
      -- Finished exams that cannot be copied (a file is missing), so they are not tried again.
      CREATE TABLE library_skipped (run_id TEXT PRIMARY KEY);
      -- Students see library material only when a teacher opens it to a group or to chosen students.
      CREATE TABLE library_access (
        id TEXT PRIMARY KEY, library_id TEXT NOT NULL REFERENCES library_exams(id),
        academy_id TEXT NOT NULL REFERENCES academies(id),
        teacher_id TEXT REFERENCES users(id) ON DELETE SET NULL, teacher_name TEXT NOT NULL,
        group_id TEXT REFERENCES academy_groups(id) ON DELETE SET NULL,
        -- 'group': every student of the group at the material's level, including students who join later.
        -- 'students': only the students listed in library_access_students.
        audience TEXT NOT NULL CHECK(audience IN ('group','students')),
        scope TEXT NOT NULL, title TEXT NOT NULL, due_at TEXT,
        policy TEXT NOT NULL CHECK(policy IN ('auto','teacher')),
        opened_at TEXT NOT NULL, closed_at TEXT
      );
      CREATE INDEX library_access_teacher ON library_access(teacher_id, opened_at);
      CREATE INDEX library_access_academy ON library_access(academy_id, closed_at);
      CREATE TABLE library_access_students (
        access_id TEXT NOT NULL REFERENCES library_access(id) ON DELETE CASCADE,
        student_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        PRIMARY KEY(access_id, student_id)
      );
      CREATE INDEX library_access_student ON library_access_students(student_id);
      -- Exams taken from the library. They are copies, so they never enter the library again.
      CREATE TABLE library_copies (
        run_id TEXT PRIMARY KEY REFERENCES runs(id) ON DELETE CASCADE,
        library_id TEXT NOT NULL REFERENCES library_exams(id),
        access_id TEXT REFERENCES library_access(id), user_id TEXT NOT NULL,
        UNIQUE(access_id, user_id)
      );
      -- A teacher can stop the students of a group from creating new AI material.
      ALTER TABLE academy_groups ADD COLUMN student_generation INTEGER NOT NULL DEFAULT 1 CHECK(student_generation IN (0,1));
    `,
  },
] as const

export function migrateMultiacademy(db: DatabaseSync, backfill?: () => void) {
  const alreadyInTransaction = db.isTransaction
  db.exec('PRAGMA foreign_keys = ON')
  if (!alreadyInTransaction) db.exec('BEGIN IMMEDIATE')
  try {
    db.exec('CREATE TABLE IF NOT EXISTS multiacademy_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)')
    const versions = new Set(db.prepare('SELECT version FROM multiacademy_migrations').all().map(row => Number(row.version)))
    for (const migration of migrations) {
      if (versions.has(migration.version)) continue
      db.exec(migration.sql)
      db.prepare('INSERT INTO multiacademy_migrations (version, applied_at) VALUES (?, ?)').run(migration.version, new Date().toISOString())
    }
    backfill?.()
    if (!alreadyInTransaction) db.exec('COMMIT')
  } catch (error) {
    if (!alreadyInTransaction) db.exec('ROLLBACK')
    throw error
  }
}
