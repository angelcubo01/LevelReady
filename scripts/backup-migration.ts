import { resolve } from 'node:path'
import { createMigrationBackup } from '../lib/migration-backup'

const args = process.argv.slice(2)
if (args.length !== 2 || args[0] !== '--confirm-offline') {
  console.error('Stop every LevelReady process, then run: npm run backup:migration -- --confirm-offline <new-backup-directory>')
  process.exitCode = 1
} else {
  try {
    await createMigrationBackup(process.env.B2_DATA_DIR ?? 'data', args[1])
    console.log('Migration backup created at ' + resolve(args[1]) + '. API credentials were not copied.')
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Backup failed.')
    process.exitCode = 1
  }
}
