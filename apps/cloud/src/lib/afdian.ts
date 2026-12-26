import { isValidEmailFormat } from '@tavern-chat/core'
import { md5Hex } from './crypto.ts'

export type AfdianOrderRecord = {
  outTradeNo: string
  planId: string
  planTitle: string
  totalAmount: string
  status: number
  remark: string
  raw: Record<string, unknown>
}

export type AfdianConfig = {
  userId?: string
  apiToken?: string
  apiBaseUrl?: string
  webhookSecret?: string
  proPlanIds?: string[]
  minAmount?: number
}

export interface AfdianClient {
  isConfigured(): boolean
  queryOrder(outTradeNo: string): Promise<AfdianOrderRecord | null>
}

export function extractEmailFromRemark(remark: string): string | null {
  const match = remark.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/)
  if (!match) return null
  const candidate = match[0].trim().toLowerCase()
  return isValidEmailFormat(candidate) ? candidate : null
}

export function parseAfdianOrderObject(raw: unknown): AfdianOrderRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const obj = raw as Record<string, unknown>
  const outTradeNo = typeof obj.out_trade_no === 'string' ? obj.out_trade_no.trim() : ''
  if (!outTradeNo) return null

  const totalAmount =
    typeof obj.total_amount === 'string'
      ? obj.total_amount.trim()
      : typeof obj.total_amount === 'number'
        ? String(obj.total_amount)
        : typeof obj.show_amount === 'string'
          ? obj.show_amount.trim()
          : '0'

  return {
    outTradeNo,
    planId: typeof obj.plan_id === 'string' ? obj.plan_id.trim() : '',
    planTitle: typeof obj.plan_title === 'string' ? obj.plan_title.trim() : '',
    totalAmount,
    status: typeof obj.status === 'number' ? obj.status : Number(obj.status ?? 0),
    remark: typeof obj.remark === 'string' ? obj.remark.trim() : '',
    raw: obj,
  }
}

export function isQualifyingAfdianOrder(
  order: AfdianOrderRecord,
  config: AfdianConfig
): { ok: true } | { ok: false; reason: string } {
  if (order.status !== 2) {
    return { ok: false, reason: '该爱发电订单尚未完成支付或已失效' }
  }

  const allowedPlans = (config.proPlanIds ?? []).map((p) => p.trim()).filter(Boolean)
  if (allowedPlans.length > 0 && order.planId && !allowedPlans.includes(order.planId)) {
    return { ok: false, reason: '该爱发电订单对应的发电方案不包含买断版授权' }
  }

  const minAmount = typeof config.minAmount === 'number' && Number.isFinite(config.minAmount)
    ? config.minAmount
    : 9.9
  const paid = Number.parseFloat(order.totalAmount)
  if (minAmount > 0 && (!Number.isFinite(paid) || paid + 0.0001 < minAmount)) {
    return {
      ok: false,
      reason: `订单金额（¥${order.totalAmount}）低于买断版要求（¥${minAmount}）`,
    }
  }

  return { ok: true }
}

export function buildAfdianSign(userId: string, token: string, paramsJson: string, ts: number): string {
  return md5Hex(`${token}params${paramsJson}ts${ts}user_id${userId}`)
}

export function createAfdianClient(config: AfdianConfig): AfdianClient {
  const userId = config.userId?.trim() ?? ''
  const apiToken = config.apiToken?.trim() ?? ''
  const apiBaseUrl = (config.apiBaseUrl?.trim() || 'https://ifdian.net').replace(/\/+$/, '')

  return {
    isConfigured() {
      return Boolean(userId && apiToken)
    },
    async queryOrder(outTradeNo: string): Promise<AfdianOrderRecord | null> {
      if (!userId || !apiToken) {
        throw new Error('服务端尚未配置爱发电开发者凭证（AFDIAN_USER_ID / AFDIAN_API_TOKEN）')
      }
      const cleanNo = outTradeNo.trim()
      if (!cleanNo) return null

      const ts = Math.floor(Date.now() / 1000)
      const paramsJson = JSON.stringify({ out_trade_no: cleanNo })
      const sign = buildAfdianSign(userId, apiToken, paramsJson, ts)

      const res = await fetch(`${apiBaseUrl}/api/open/query-order`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: userId,
          params: paramsJson,
          ts,
          sign,
        }),
      })
      if (!res.ok) {
        throw new Error(`查询爱发电订单失败（HTTP ${res.status}）`)
      }
      const body = (await res.json()) as {
        ec?: number
        em?: string
        data?: { list?: unknown[] }
      }
      if (body.ec !== 200) {
        throw new Error(body.em || `爱发电接口返回异常（ec=${body.ec ?? 'unknown'}）`)
      }
      const list = Array.isArray(body.data?.list) ? body.data.list : []
      for (const item of list) {
        const parsed = parseAfdianOrderObject(item)
        if (parsed && parsed.outTradeNo === cleanNo) {
          return parsed
        }
      }
      return null
    },
  }
}
