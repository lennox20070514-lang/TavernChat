import type { SqlDb, SqlParam, SqlRunResult } from './types.ts'

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>
  first<T = Record<string, unknown>>(): Promise<T | null>
  run(): Promise<{ meta?: { changes?: number } }>
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike
  exec(query: string): Promise<unknown>
}

export function createD1SqlDb(d1: D1DatabaseLike): SqlDb {
  return {
    async exec(sql: string) {
      await d1.prepare(sql).run()
    },
    async queryAll<T extends Record<string, unknown>>(sql: string, params: SqlParam[] = []) {
      const stmt = params.length > 0 ? d1.prepare(sql).bind(...params) : d1.prepare(sql)
      const res = await stmt.all<T>()
      return res.results ?? []
    },
    async queryOne<T extends Record<string, unknown>>(sql: string, params: SqlParam[] = []) {
      const stmt = params.length > 0 ? d1.prepare(sql).bind(...params) : d1.prepare(sql)
      const row = await stmt.first<T>()
      return row ?? null
    },
    async run(sql: string, params: SqlParam[] = []): Promise<SqlRunResult> {
      const stmt = params.length > 0 ? d1.prepare(sql).bind(...params) : d1.prepare(sql)
      const res = await stmt.run()
      return { changes: Number(res.meta?.changes ?? 0) }
    },
  }
}
