export type SqlParam = string | number | null

export type SqlRunResult = {
  changes: number
}

export interface SqlDb {
  exec(sql: string): Promise<void>
  queryAll<T extends Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T[]>
  queryOne<T extends Record<string, unknown>>(sql: string, params?: SqlParam[]): Promise<T | null>
  run(sql: string, params?: SqlParam[]): Promise<SqlRunResult>
  close?: () => void
}
