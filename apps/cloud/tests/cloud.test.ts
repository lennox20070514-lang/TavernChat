import assert from 'node:assert/strict'
import test from 'node:test'
import {
  generateLicenseKeyPair,
  verifySignedLicenseCertificate,
  type SignedLicenseCertificate,
} from '@tavern-chat/core'
import { createCloudApp } from '../src/app.ts'
import { openNodeSqliteDb } from '../src/db/nodeSqlite.ts'
import type { AfdianClient, AfdianOrderRecord } from '../src/lib/afdian.ts'
import { md5Hex } from '../src/lib/crypto.ts'

async function createTestHarness(options?: {
  maxDevicesPerUser?: number
  afdianOrders?: Record<string, AfdianOrderRecord>
}) {
  const { publicKeyJwk, privateKeyJwk } = await generateLicenseKeyPair()
  const db = openNodeSqliteDb(':memory:')
  const sentCodes: Array<{ email: string; code: string }> = []
  let now = 1_765_000_000_000

  const mockOrders = options?.afdianOrders ?? {}
  const afdianClient: AfdianClient = {
    isConfigured: () => true,
    async queryOrder(outTradeNo: string) {
      return mockOrders[outTradeNo] ?? null
    },
  }

  const app = createCloudApp({
    db,
    mailer: {
      async sendLoginCode(email, code) {
        sentCodes.push({ email, code })
      },
    },
    afdianClient,
    now: () => now,
    config: {
      appId: 'tavernchat',
      authSecret: 'test-auth-secret-32-chars-minimum',
      adminSecret: 'test-admin-secret-xyz',
      licensePrivateKeyJwk: privateKeyJwk,
      licensePublicKeyJwk: publicKeyJwk,
      maxDevicesPerUser: options?.maxDevicesPerUser ?? 2,
      offlineGraceDays: 30,
      corsOrigins: '*',
      devReturnEmailCode: false,
      otpCooldownMs: 0,
      exposePublicKeyInHealth: true,
      afdian: {
        webhookSecret: 'wh-secret-999',
        minAmount: 9.9,
      },
    },
  })

  async function jsonReq(
    method: string,
    path: string,
    body?: unknown,
    headers?: Record<string, string>
  ) {
    const res = await app.request(path, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(headers ?? {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    })
    const data = (await res.json()) as Record<string, unknown>
    return { status: res.status, data }
  }

  async function loginAs(email: string, deviceKey: string, deviceName = 'Test Phone') {
    const sendRes = await jsonReq('POST', '/api/v1/auth/send-code', { email })
    assert.equal(sendRes.status, 200)
    const latest = sentCodes[sentCodes.length - 1]
    assert.ok(latest && latest.email === email)
    return jsonReq('POST', '/api/v1/auth/verify-code', {
      email,
      code: latest.code,
      deviceKey,
      deviceName,
      platform: 'android',
    })
  }

  return {
    app,
    db,
    publicKeyJwk,
    sentCodes,
    jsonReq,
    loginAs,
    advanceMs(ms: number) {
      now += ms
    },
    getNow: () => now,
    close: () => db.close?.(),
  }
}

test('MD5 pure TS implementation matches RFC 1321 test vectors for Afdian API signing', () => {
  assert.equal(md5Hex(''), 'd41d8cd98f00b204e9800998ecf8427e')
  assert.equal(md5Hex('abc'), '900150983cd24fb0d6963f7d28e17f72')
  assert.equal(md5Hex('message digest'), 'f96b697d7cb7938d525a2f31aaf161d0')
})

test('OTP login, ES256 offline certificate verification, batch code generation & redeem anti-double-spend', async () => {
  const h = await createTestHarness()
  try {
    // 1. 登录并验证初始为 free 证书
    const login = await h.loginAs('alice@example.com', 'dev_alice_1', 'Alice Android')
    assert.equal(login.status, 200)
    assert.equal(login.data.isPro, false)
    const accessToken = login.data.accessToken as string
    const initialCert = login.data.certificate as SignedLicenseCertificate

    const verifyFree = await verifySignedLicenseCertificate(initialCert, h.publicKeyJwk, {
      now: h.getNow(),
      expectedAppId: 'tavernchat',
      expectedDeviceKey: 'dev_alice_1',
    })
    assert.equal(verifyFree.valid, true)
    if (verifyFree.valid) assert.equal(verifyFree.isPro, false)

    // 2. 管理员批量生成 3 个买断激活码（错误密钥必须 401）
    const badAdmin = await h.jsonReq(
      'POST',
      '/api/v1/admin/codes/generate',
      { count: 3, batchName: 'xhs-launch' },
      { 'X-Admin-Secret': 'wrong' }
    )
    assert.equal(badAdmin.status, 401)

    const gen = await h.jsonReq(
      'POST',
      '/api/v1/admin/codes/generate',
      { count: 3, batchName: 'xhs-launch' },
      { 'X-Admin-Secret': 'test-admin-secret-xyz' }
    )
    assert.equal(gen.status, 200)
    const codes = gen.data.codes as string[]
    assert.equal(codes.length, 3)
    assert.match(codes[0]!, /^TC-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/)

    // 3. Alice 用小写去横杠形式兑换激活码（验证容错）
    const messyCode = codes[0]!.replace(/-/g, '').toLowerCase()
    const redeem = await h.jsonReq(
      'POST',
      '/api/v1/licenses/redeem',
      { code: messyCode },
      { Authorization: `Bearer ${accessToken}` }
    )
    assert.equal(redeem.status, 200)
    assert.equal(redeem.data.isPro, true)

    const proCert = redeem.data.certificate as SignedLicenseCertificate
    const verifyPro = await verifySignedLicenseCertificate(proCert, h.publicKeyJwk, {
      now: h.getNow(),
      expectedAppId: 'tavernchat',
      expectedDeviceKey: 'dev_alice_1',
    })
    assert.equal(verifyPro.valid, true)
    if (verifyPro.valid) {
      assert.equal(verifyPro.isPro, true)
      assert.equal(verifyPro.payload.plan, 'lifetime')
      assert.equal(verifyPro.payload.expiresAt, null)
    }

    // 4. Bob 尝试重复使用同一个激活码必须被 409 拦截
    const bobLogin = await h.loginAs('bob@example.com', 'dev_bob_1', 'Bob PC')
    const bobRedeem = await h.jsonReq(
      'POST',
      '/api/v1/licenses/redeem',
      { code: codes[0] },
      { Authorization: `Bearer ${bobLogin.data.accessToken as string}` }
    )
    assert.equal(bobRedeem.status, 409)
  } finally {
    h.close()
  }
})

test('Device limit enforcement, replace-device flow, and immediate revocation of kicked device', async () => {
  const h = await createTestHarness({ maxDevicesPerUser: 2 })
  try {
    const d1 = await h.loginAs('multi@example.com', 'dk_1', 'Phone 1')
    assert.equal(d1.status, 200)
    const d2 = await h.loginAs('multi@example.com', 'dk_2', 'PC 2')
    assert.equal(d2.status, 200)

    // 第 3 台设备触发上限，返回 replaceToken 和旧设备列表
    const d3 = await h.loginAs('multi@example.com', 'dk_3', 'iPad 3')
    assert.equal(d3.status, 409)
    assert.equal(d3.data.code, 'DEVICE_LIMIT_REACHED')
    const devices = d3.data.devices as Array<{ id: string; deviceKey: string }>
    assert.equal(devices.length, 2)
    const d1Record = devices.find((d) => d.deviceKey === 'dk_1')!

    // 踢掉 Phone 1 完成 iPad 3 登录
    const replaced = await h.jsonReq('POST', '/api/v1/auth/replace-device', {
      replaceToken: d3.data.replaceToken,
      revokeDeviceId: d1Record.id,
    })
    assert.equal(replaced.status, 200)
    assert.equal((replaced.data.devices as unknown[]).length, 2)

    // 被踢掉的 Phone 1 访问 /account/me 和 /auth/refresh 立即返回 401 DEVICE_REVOKED
    const kickedMe = await h.jsonReq('GET', '/api/v1/account/me', undefined, {
      Authorization: `Bearer ${d1.data.accessToken as string}`,
    })
    assert.equal(kickedMe.status, 401)
    assert.equal(kickedMe.data.code, 'DEVICE_REVOKED')

    const kickedRefresh = await h.jsonReq('POST', '/api/v1/auth/refresh', {
      refreshToken: d1.data.refreshToken,
      deviceKey: 'dk_1',
    })
    assert.equal(kickedRefresh.status, 401)
    assert.equal(kickedRefresh.data.code, 'DEVICE_REVOKED')
  } finally {
    h.close()
  }
})

test('Afdian webhook pending grant auto-activates on first login, and manual order claim verifies & locks order', async () => {
  const afdianOrders: Record<string, AfdianOrderRecord> = {
    '202611290001': {
      outTradeNo: '202611290001',
      planId: 'plan_pro_lifetime',
      planTitle: 'TavernChat 永久买断版',
      totalAmount: '24.90',
      status: 2,
      remark: '我的注册邮箱是 newbuyer@example.com 谢谢',
      raw: { out_trade_no: '202611290001', status: 2, total_amount: '24.90' },
    },
    '202611290002': {
      outTradeNo: '202611290002',
      planId: 'plan_pro_lifetime',
      planTitle: 'TavernChat 永久买断版',
      totalAmount: '19.90',
      status: 2,
      remark: '忘了写邮箱',
      raw: { out_trade_no: '202611290002', status: 2, total_amount: '19.90' },
    },
  }

  const h = await createTestHarness({ afdianOrders })
  try {
    // 1. 爱发电 Webhook 在用户尚未注册前先到达 -> 预留挂账
    const whRes = await h.jsonReq(
      'POST',
      '/api/v1/webhooks/afdian?token=wh-secret-999',
      {
        ec: 200,
        data: {
          type: 'order',
          order: {
            out_trade_no: '202611290001',
            status: 2,
            total_amount: '24.90',
            remark: '我的注册邮箱是 newbuyer@example.com 谢谢',
          },
        },
      }
    )
    assert.equal(whRes.status, 200)
    assert.equal(whRes.data.ec, 200)

    // 用户稍后首次用该邮箱登录 -> 自动到账 Pro 永久版！
    const firstLogin = await h.loginAs('newbuyer@example.com', 'dk_new_1', 'iPhone Safari')
    assert.equal(firstLogin.status, 200)
    assert.equal(firstLogin.data.isPro, true)
    assert.equal(firstLogin.data.autoGrantedCount, 1)

    // 2. 另一位买家忘写邮箱 -> 登录 App 后粘贴订单号一键认领
    const forgotLogin = await h.loginAs('forgot@example.com', 'dk_forgot_1', 'Windows PC')
    assert.equal(forgotLogin.data.isPro, false)

    const claimRes = await h.jsonReq(
      'POST',
      '/api/v1/licenses/claim-afdian',
      { outTradeNo: '202611290002' },
      { Authorization: `Bearer ${forgotLogin.data.accessToken as string}` }
    )
    assert.equal(claimRes.status, 200)
    assert.equal(claimRes.data.isPro, true)

    // 第三个账号尝试冒领同一个订单号 -> 409 拒绝
    const thief = await h.loginAs('thief@example.com', 'dk_thief_1', 'PC')
    const thiefClaim = await h.jsonReq(
      'POST',
      '/api/v1/licenses/claim-afdian',
      { outTradeNo: '202611290002' },
      { Authorization: `Bearer ${thief.data.accessToken as string}` }
    )
    assert.equal(thiefClaim.status, 409)
  } finally {
    h.close()
  }
})

test('Account profile supports custom nickname & avatar updates with validation and persistence', async () => {
  const h = await createTestHarness()
  try {
    const login = await h.loginAs('creator@example.com', 'dk_prof_1', 'Web Browser')
    assert.equal(login.status, 200)
    const token = login.data.accessToken as string

    // 合法更新昵称与压缩头像 DataURL
    const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
    const updated = await h.jsonReq(
      'POST',
      '/api/v1/account/profile',
      { nickname: '時東', avatar: tinyPng },
      { Authorization: `Bearer ${token}` }
    )
    assert.equal(updated.status, 200)
    assert.equal((updated.data.user as { nickname?: string }).nickname, '時東')
    assert.equal((updated.data.user as { avatar?: string }).avatar, tinyPng)

    // 校验 /account/me 持久化生效
    const me = await h.jsonReq('GET', '/api/v1/account/me', undefined, {
      Authorization: `Bearer ${token}`,
    })
    assert.equal(me.status, 200)
    assert.equal((me.data.user as { nickname?: string }).nickname, '時東')
    assert.equal((me.data.user as { avatar?: string }).avatar, tinyPng)

    // 非法头像必须被 400 拒绝
    const badAvatar = await h.jsonReq(
      'POST',
      '/api/v1/account/profile',
      { avatar: 'https://evil.example/a.png' },
      { Authorization: `Bearer ${token}` }
    )
    assert.equal(badAvatar.status, 400)
  } finally {
    h.close()
  }
})

test('Admin direct Pro grant works before & after login, and reusable friend code supports multiple accounts + revoke', async () => {
  const h = await createTestHarness()
  try {
    // 1. 管理员给尚未注册的老板邮箱预授 Pro 永久权限 -> 首次登录自动到账
    const pendingGrant = await h.jsonReq(
      'POST',
      '/api/v1/admin/licenses/grant',
      { email: 'owner@qq.com', plan: 'lifetime', note: 'owner-vip' },
      { 'X-Admin-Secret': 'test-admin-secret-xyz' }
    )
    assert.equal(pendingGrant.status, 200)
    assert.equal(pendingGrant.data.mode, 'pending_until_first_login')

    const ownerLogin = await h.loginAs('owner@qq.com', 'dk_owner_1', 'Owner PC')
    assert.equal(ownerLogin.status, 200)
    assert.equal(ownerLogin.data.isPro, true)

    // 2. 管理员给已注册账号直接授 Pro -> 立即生效
    const user2 = await h.loginAs('vip2@example.com', 'dk_vip2_1', 'Phone')
    assert.equal(user2.data.isPro, false)
    const directGrant = await h.jsonReq(
      'POST',
      '/api/v1/admin/licenses/grant',
      { email: 'vip2@example.com', plan: 'lifetime' },
      { 'X-Admin-Secret': 'test-admin-secret-xyz' }
    )
    assert.equal(directGrant.status, 200)
    assert.equal(directGrant.data.mode, 'granted_immediately')
    const me2 = await h.jsonReq('GET', '/api/v1/account/me', undefined, {
      Authorization: `Bearer ${user2.data.accessToken as string}`,
    })
    assert.equal(me2.data.isPro, true)

    // 3. 生成 1 个永久有效可复用亲友码（maxUses: 0）
    const genRes = await h.jsonReq(
      'POST',
      '/api/v1/admin/codes/generate',
      { count: 1, prefix: 'VIP', plan: 'lifetime', maxUses: 0, batchName: 'friends-vip' },
      { 'X-Admin-Secret': 'test-admin-secret-xyz' }
    )
    assert.equal(genRes.status, 200)
    const friendCode = (genRes.data.codes as string[])[0]
    assert.ok(friendCode?.startsWith('VIP-'))

    // 朋友 A 兑换 -> 成功解锁 Pro，再次兑换幂等返回 alreadyOwned
    const friendA = await h.loginAs('frienda@example.com', 'dk_fa_1', 'iOS')
    const redeemA1 = await h.jsonReq(
      'POST',
      '/api/v1/licenses/redeem',
      { code: friendCode },
      { Authorization: `Bearer ${friendA.data.accessToken as string}` }
    )
    assert.equal(redeemA1.status, 200)
    assert.equal(redeemA1.data.isPro, true)

    const redeemA2 = await h.jsonReq(
      'POST',
      '/api/v1/licenses/redeem',
      { code: friendCode },
      { Authorization: `Bearer ${friendA.data.accessToken as string}` }
    )
    assert.equal(redeemA2.status, 200)
    assert.equal(redeemA2.data.alreadyOwned, true)

    // 朋友 B 用同一个亲友码兑换 -> 同样成功解锁 Pro！
    const friendB = await h.loginAs('friendb@example.com', 'dk_fb_1', 'Android')
    const redeemB = await h.jsonReq(
      'POST',
      '/api/v1/licenses/redeem',
      { code: friendCode },
      { Authorization: `Bearer ${friendB.data.accessToken as string}` }
    )
    assert.equal(redeemB.status, 200)
    assert.equal(redeemB.data.isPro, true)

    // 管理员随时可停用该亲友码 -> 后续路人 C 无法再兑换
    const revokeRes = await h.jsonReq(
      'POST',
      '/api/v1/admin/codes/revoke',
      { code: friendCode },
      { 'X-Admin-Secret': 'test-admin-secret-xyz' }
    )
    assert.equal(revokeRes.status, 200)

    const strangerC = await h.loginAs('strangerc@example.com', 'dk_sc_1', 'Web')
    const redeemC = await h.jsonReq(
      'POST',
      '/api/v1/licenses/redeem',
      { code: friendCode },
      { Authorization: `Bearer ${strangerC.data.accessToken as string}` }
    )
    assert.equal(redeemC.status, 409)
  } finally {
    h.close()
  }
})

test('Email OTP first registration + password login, lockout protection, OTP password reset, and account password update', async () => {
  const h = await createTestHarness()
  try {
    // 1. 首次验证码注册时直接附带密码
    const send1 = await h.jsonReq('POST', '/api/v1/auth/send-code', { email: 'pwuser@example.com' })
    assert.equal(send1.status, 200)
    const code1 = h.sentCodes[h.sentCodes.length - 1]!.code
    const verify1 = await h.jsonReq('POST', '/api/v1/auth/verify-code', {
      email: 'pwuser@example.com',
      code: code1,
      password: 'MySecret123',
      deviceKey: 'dk_pw_1',
      deviceName: 'Mac',
      platform: 'mac-web',
    })
    assert.equal(verify1.status, 200)
    assert.equal((verify1.data.user as { hasPassword?: boolean }).hasPassword, true)

    // 2. 第二台设备直接用邮箱 + 密码免验证码登录
    const pwLogin = await h.jsonReq('POST', '/api/v1/auth/login-password', {
      email: 'pwuser@example.com',
      password: 'MySecret123',
      deviceKey: 'dk_pw_2',
      deviceName: 'Phone',
      platform: 'ios-web',
    })
    assert.equal(pwLogin.status, 200)
    assert.equal((pwLogin.data.user as { email?: string }).email, 'pwuser@example.com')

    // 3. 连续 5 次密码错误触发 429 临时锁定
    for (let i = 0; i < 4; i += 1) {
      const bad = await h.jsonReq('POST', '/api/v1/auth/login-password', {
        email: 'pwuser@example.com',
        password: 'WrongPassword',
        deviceKey: 'dk_pw_2',
      })
      assert.equal(bad.status, 401)
    }
    const locked = await h.jsonReq('POST', '/api/v1/auth/login-password', {
      email: 'pwuser@example.com',
      password: 'WrongPassword',
      deviceKey: 'dk_pw_2',
    })
    assert.equal(locked.status, 429)
    assert.equal(locked.data.code, 'PASSWORD_LOCKED')

    // 4. 忘记密码/被锁时，用邮箱验证码登录并重置新密码 -> 立即解锁生效
    await h.jsonReq('POST', '/api/v1/auth/send-code', { email: 'pwuser@example.com' })
    const code2 = h.sentCodes[h.sentCodes.length - 1]!.code
    const resetRes = await h.jsonReq('POST', '/api/v1/auth/verify-code', {
      email: 'pwuser@example.com',
      code: code2,
      password: 'NewPassword456',
      deviceKey: 'dk_pw_2',
    })
    assert.equal(resetRes.status, 200)

    const loginAfterReset = await h.jsonReq('POST', '/api/v1/auth/login-password', {
      email: 'pwuser@example.com',
      password: 'NewPassword456',
      deviceKey: 'dk_pw_2',
    })
    assert.equal(loginAfterReset.status, 200)

    // 5. 未设密码的老用户尝试密码登录 -> 提示先验证码登录，登录后可自助设置与修改密码
    const noPwUser = await h.loginAs('nopw@example.com', 'dk_nopw_1', 'PC')
    assert.equal((noPwUser.data.user as { hasPassword?: boolean }).hasPassword, false)

    const tryPw = await h.jsonReq('POST', '/api/v1/auth/login-password', {
      email: 'nopw@example.com',
      password: 'AnyPassword',
      deviceKey: 'dk_nopw_1',
    })
    assert.equal(tryPw.status, 400)
    assert.equal(tryPw.data.code, 'PASSWORD_NOT_SET')

    const token = noPwUser.data.accessToken as string
    const setPw = await h.jsonReq(
      'POST',
      '/api/v1/account/password',
      { password: 'FirstSet789' },
      { Authorization: `Bearer ${token}` }
    )
    assert.equal(setPw.status, 200)
    assert.equal((setPw.data.user as { hasPassword?: boolean }).hasPassword, true)

    // 已设置密码后再修改，必须核验 currentPassword
    const badChange = await h.jsonReq(
      'POST',
      '/api/v1/account/password',
      { currentPassword: 'wrong', password: 'SecondSet999' },
      { Authorization: `Bearer ${token}` }
    )
    assert.equal(badChange.status, 401)

    const goodChange = await h.jsonReq(
      'POST',
      '/api/v1/account/password',
      { currentPassword: 'FirstSet789', password: 'SecondSet999' },
      { Authorization: `Bearer ${token}` }
    )
    assert.equal(goodChange.status, 200)
  } finally {
    h.close()
  }
})

test('Edge market proxy strictly enforces allowlisted hosts, protocols, and POST restrictions', async () => {
  const h = await createTestHarness()
  try {
    // 1. 禁止访问非白名单主机（防 SSRF）
    const ssrf = await h.jsonReq('POST', '/api/v1/market/proxy', {
      url: 'https://internal.example.com/secret',
      as: 'text',
    })
    assert.equal(ssrf.status, 403)

    // 2. 禁止 http:// 明文或 localhost 地址
    const localProbe = await h.jsonReq('POST', '/api/v1/market/proxy', {
      url: 'http://127.0.0.1:8080/admin',
      as: 'text',
    })
    assert.equal(localProbe.status, 403)

    // 3. 禁止向非 Pygmalion 白名单主机发送 POST
    const badPost = await h.jsonReq('POST', '/api/v1/market/proxy', {
      url: 'https://api.wyvern.chat/exploreSearch/characters',
      method: 'POST',
      body: {},
      as: 'text',
    })
    assert.equal(badPost.status, 403)

    // 4. 图片代理严格拦截非白名单域名
    const badImg = await h.app.request(
      'http://local/api/v1/market/image?url=' + encodeURIComponent('https://evil.example.com/x.png')
    )
    assert.equal(badImg.status, 403)
  } finally {
    h.close()
  }
})
