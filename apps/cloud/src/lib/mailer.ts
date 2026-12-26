export type MailerMode = 'console' | 'resend' | 'webhook'

export type MailerConfig = {
  mode: MailerMode
  from: string
  resendApiKey?: string
  webhookUrl?: string
  webhookToken?: string
}

export interface Mailer {
  sendLoginCode(email: string, code: string, ttlMinutes: number): Promise<void>
}

export function createMailer(config: MailerConfig): Mailer {
  return {
    async sendLoginCode(email: string, code: string, ttlMinutes: number) {
      const subject = `TavernChat 登录验证码：${code}`
      const text = `你的 TavernChat 邮箱登录验证码为：${code}\n\n验证码 ${ttlMinutes} 分钟内有效，请勿泄露给他人。如非本人操作请忽略此邮件。`
      const html = `
        <div style="font-family:system-ui,-apple-system,sans-serif;max-width:460px;margin:0 auto;padding:24px;border:1px solid #eceef2;border-radius:14px;color:#16181d;">
          <h2 style="margin:0 0 12px;font-size:18px;">TavernChat 账号验证</h2>
          <p style="margin:0 0 16px;color:#565d6a;font-size:14px;line-height:1.6;">你正在登录 TavernChat 账号，请输入以下 6 位验证码完成验证：</p>
          <div style="font-size:28px;font-weight:700;letter-spacing:6px;padding:14px 18px;border-radius:10px;background:#f7f8fa;text-align:center;color:#2563eb;">${code}</div>
          <p style="margin:16px 0 0;color:#8a92a1;font-size:12px;">验证码 ${ttlMinutes} 分钟内有效，如非本人操作请忽略此邮件。</p>
        </div>
      `.trim()

      if (config.mode === 'resend') {
        if (!config.resendApiKey) {
          throw new Error('RESEND_API_KEY 未配置，无法发送验证码邮件')
        }
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${config.resendApiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: config.from,
            to: [email],
            subject,
            text,
            html,
          }),
        })
        if (!res.ok) {
          const detail = await res.text().catch(() => res.statusText)
          throw new Error(`Resend 邮件发送失败（HTTP ${res.status}）：${detail.slice(0, 160)}`)
        }
        return
      }

      if (config.mode === 'webhook') {
        if (!config.webhookUrl) {
          throw new Error('MAIL_WEBHOOK_URL 未配置，无法发送验证码邮件')
        }
        const headers: Record<string, string> = { 'Content-Type': 'application/json' }
        if (config.webhookToken) {
          headers['Authorization'] = `Bearer ${config.webhookToken}`
        }
        const res = await fetch(config.webhookUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify({ to: email, from: config.from, subject, text, html, code }),
        })
        if (!res.ok) {
          const detail = await res.text().catch(() => res.statusText)
          throw new Error(`自定义邮件接口发送失败（HTTP ${res.status}）：${detail.slice(0, 160)}`)
        }
        return
      }

      // 开发控制台模式：直接在终端打印验证码，便于本地零配置联调
      console.log(`[TavernChat Cloud][OTP] ${email} -> 验证码: ${code} (${ttlMinutes} 分钟有效)`)
    },
  }
}
