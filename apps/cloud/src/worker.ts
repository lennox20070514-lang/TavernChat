import { DEFAULT_LICENSE_APP_ID } from '@tavern-chat/core'
import { createCloudApp, type CloudAppConfig } from './app.ts'
import { createD1SqlDb, type D1DatabaseLike } from './db/d1.ts'
import { createMailer, type MailerMode } from './lib/mailer.ts'

export type WorkerEnv = {
  DB: D1DatabaseLike
  APP_ID?: string
  AUTH_SECRET: string
  ADMIN_SECRET: string
  LICENSE_PRIVATE_KEY_JWK: string
  LICENSE_PUBLIC_KEY_JWK: string
  MAX_DEVICES_PER_USER?: string
  OFFLINE_GRACE_DAYS?: string
  CORS_ORIGINS?: string
  MAILER_MODE?: string
  MAIL_FROM?: string
  RESEND_API_KEY?: string
  MAIL_WEBHOOK_URL?: string
  MAIL_WEBHOOK_TOKEN?: string
  DEV_RETURN_EMAIL_CODE?: string
  EXPOSE_PUBLIC_KEY_IN_HEALTH?: string
  AFDIAN_USER_ID?: string
  AFDIAN_API_TOKEN?: string
  AFDIAN_API_BASE_URL?: string
  AFDIAN_WEBHOOK_SECRET?: string
  AFDIAN_PRO_PLAN_IDS?: string
  AFDIAN_MIN_AMOUNT?: string
}

function buildWorkerApp(env: WorkerEnv, skipAutoSchema: boolean) {
  const mailerModeRaw = (env.MAILER_MODE?.trim() || 'resend').toLowerCase()
  const mailerMode: MailerMode =
    mailerModeRaw === 'console' || mailerModeRaw === 'webhook' ? mailerModeRaw : 'resend'

  const config: CloudAppConfig = {
    appId: env.APP_ID?.trim() || DEFAULT_LICENSE_APP_ID,
    authSecret: env.AUTH_SECRET,
    adminSecret: env.ADMIN_SECRET,
    licensePrivateKeyJwk: JSON.parse(env.LICENSE_PRIVATE_KEY_JWK) as JsonWebKey,
    licensePublicKeyJwk: JSON.parse(env.LICENSE_PUBLIC_KEY_JWK) as JsonWebKey,
    maxDevicesPerUser: Number(env.MAX_DEVICES_PER_USER || 5) || 5,
    offlineGraceDays: Number(env.OFFLINE_GRACE_DAYS || 30) || 30,
    corsOrigins: env.CORS_ORIGINS?.trim() || '*',
    devReturnEmailCode: env.DEV_RETURN_EMAIL_CODE === 'true',
    exposePublicKeyInHealth: env.EXPOSE_PUBLIC_KEY_IN_HEALTH === 'true',
    afdian: {
      userId: env.AFDIAN_USER_ID?.trim(),
      apiToken: env.AFDIAN_API_TOKEN?.trim(),
      apiBaseUrl: env.AFDIAN_API_BASE_URL?.trim() || 'https://ifdian.net',
      webhookSecret: env.AFDIAN_WEBHOOK_SECRET?.trim(),
      proPlanIds: (env.AFDIAN_PRO_PLAN_IDS || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      minAmount: Number(env.AFDIAN_MIN_AMOUNT || 9.9),
    },
  }

  return createCloudApp({
    db: createD1SqlDb(env.DB),
    mailer: createMailer({
      mode: mailerMode,
      from: env.MAIL_FROM?.trim() || 'TavernChat <noreply@example.com>',
      resendApiKey: env.RESEND_API_KEY?.trim(),
      webhookUrl: env.MAIL_WEBHOOK_URL?.trim(),
      webhookToken: env.MAIL_WEBHOOK_TOKEN?.trim(),
    }),
    config,
    skipAutoSchema,
  })
}

let initialized = false

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const app = buildWorkerApp(env, initialized)
    if (initialized) {
      // 已在当前 isolate 初始化过表结构，直接处理请求
      return app.fetch(request)
    }
    const res = await app.fetch(request)
    if (res.status < 500) {
      initialized = true
    }
    return res
  },
}
