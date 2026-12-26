import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { SqlDb, SqlParam, SqlRunResult } from './types.ts'

export function openNodeSqliteDb(dbPath: string): SqlDb {
  const isMemory = dbPath === ':memory:'
  if (!isMemory) {
    const dir = path.dirname(path.resolve(dbPath))
    fs.mkdirSync(dir, { recursive: true })
  }

  const db = new DatabaseSync(dbPath)
  if (!isMemory) {
    db.exec('PRAGMA journal_mode = WAL;')
    db.exec('PRAGMA synchronous = NORMAL;')
  }
  db.exec('PRAGMA foreign_keys = ON;')

  return {
    async exec(sql: string) {
      db.exec(sql)
    },
    async queryAll<T extends Record<string, unknown>>(sql: string, params: SqlParam[] = []) {
      const stmt = db.prepare(sql)
      return stmt.all(...params) as T[]
    },
    async queryOne<T extends Record<string, unknown>>(sql: string, params: SqlParam[] = []) {
      const stmt = db.prepare(sql)
      const row = stmt.get(...params) as T | undefined
      return row ?? null
    },
    async run(sql: string, params: SqlParam[] = []): Promise<SqlRunResult> {
      const stmt = db.prepare(sql)
      const info = stmt.run(...params)
      return { changes: Number(info.changes ?? 0) }
    },
    close() {
      db.close()
    },
  }
}
