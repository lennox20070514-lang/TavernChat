import { useEffect, useRef } from 'react'

type Particle = {
  homeX: number
  homeY: number
  x: number
  y: number
  vx: number
  vy: number
  angle: number
  depth: number // 0.45 ~ 1.0 营造空间景深层次
  baseLen: number
  thickness: number
  phaseA: number
  phaseB: number
  speedA: number
  speedB: number
  driftAmp: number
  colorIndex: number
  baseAlpha: number
}

type PulseWave = {
  x: number
  y: number
  radius: number
  maxRadius: number
  strength: number
}

const LIGHT_PALETTE = [
  '#2563EB',
  '#3B82F6',
  '#4F46E5',
  '#0EA5E9',
  '#60A5FA',
  '#2563EB',
  '#38BDF8',
]

const DARK_PALETTE = [
  '#60A5FA',
  '#93C5FD',
  '#818CF8',
  '#38BDF8',
  '#60A5FA',
  '#A5B4FC',
  '#7DD3FC',
]

type Props = {
  theme: 'light' | 'dark'
  className?: string
}

/**
 * 失重流体张力粒子场（帧率无关 dt 积分 + 双层景深 + 高斯柔和张力场）
 */
export const AntigravityParticles = ({ theme, className }: Props) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const themeRef = useRef<'light' | 'dark'>(theme)

  useEffect(() => {
    themeRef.current = theme
  }, [theme])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d', { alpha: true })
    if (!ctx) return

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    let width = 0
    let height = 0
    let dpr = Math.min(window.devicePixelRatio || 1, 2)
    let particles: Particle[] = []
    const pulses: PulseWave[] = []

    const pointer = {
      active: false,
      targetX: -9999,
      targetY: -9999,
      x: -9999,
      y: -9999,
      vx: 0,
      vy: 0,
      energy: 0, // 0~1 平滑淡入淡出，避免鼠标进出瞬间突兀跳动
    }

    const buildParticles = () => {
      const rect = canvas.getBoundingClientRect()
      width = Math.max(1, rect.width)
      height = Math.max(1, rect.height)
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

      const spacing = width < 640 ? 58 : width < 1100 ? 60 : 64
      const cols = Math.max(5, Math.ceil(width / spacing) + 1)
      const rows = Math.max(5, Math.ceil(height / spacing) + 1)
      const offsetX = (width - (cols - 1) * spacing) / 2
      const offsetY = (height - (rows - 1) * spacing) / 2

      const centerX = width * 0.5
      const centerY = height * 0.46
      const next: Particle[] = []

      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          const jitterX = (Math.random() - 0.5) * spacing * 0.68
          const jitterY = (Math.random() - 0.5) * spacing * 0.68
          const homeX = offsetX + c * spacing + jitterX
          const homeY = offsetY + r * spacing + jitterY

          // 标题居中区保持干净呼吸感，外圈更有存在感
          const normDx = (homeX - centerX) / (width * 0.35)
          const normDy = (homeY - centerY) / (height * 0.35)
          const radial = Math.hypot(normDx, normDy)
          const centerSoften = radial < 0.85 ? 0.28 + radial * 0.55 : 1

          const depth = 0.45 + Math.random() * 0.55
          const initAngle = Math.atan2(homeY - centerY, homeX - centerX) + Math.PI * 0.5

          next.push({
            homeX,
            homeY,
            x: homeX,
            y: homeY,
            vx: 0,
            vy: 0,
            angle: initAngle,
            depth,
            baseLen: (3.6 + Math.random() * 4.2) * (0.72 + depth * 0.38),
            thickness: (1.55 + Math.random() * 0.95) * (0.78 + depth * 0.28),
            phaseA: Math.random() * Math.PI * 2,
            phaseB: Math.random() * Math.PI * 2,
            speedA: 0.00038 + Math.random() * 0.00042,
            speedB: 0.00028 + Math.random() * 0.00036,
            driftAmp: (5 + Math.random() * 8) * depth,
            colorIndex: Math.floor(Math.random() * 7),
            baseAlpha: (0.24 + depth * 0.46) * centerSoften,
          })
        }
      }
      particles = next
    }

    buildParticles()

    const onPointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect()
      const lx = e.clientX - rect.left
      const ly = e.clientY - rect.top
      const inside = lx >= -80 && lx <= rect.width + 80 && ly >= -80 && ly <= rect.height + 80
      if (!inside) {
        pointer.active = false
        return
      }
      if (!pointer.active && pointer.energy < 0.02) {
        pointer.x = lx
        pointer.y = ly
      }
      pointer.active = true
      pointer.targetX = lx
      pointer.targetY = ly
    }

    const onPointerLeave = () => {
      pointer.active = false
    }

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null
      if (target && target.closest('button, a, input, textarea, [role="dialog"]')) return
      const rect = canvas.getBoundingClientRect()
      const lx = e.clientX - rect.left
      const ly = e.clientY - rect.top
      if (lx < 0 || lx > rect.width || ly < 0 || ly > rect.height) return
      pulses.push({
        x: lx,
        y: ly,
        radius: 16,
        maxRadius: Math.min(420, Math.max(width, height) * 0.48),
        strength: 1,
      })
    }

    const resizeObserver = new ResizeObserver(() => buildParticles())
    resizeObserver.observe(canvas)
    window.addEventListener('pointermove', onPointerMove, { passive: true })
    window.addEventListener('pointerdown', onPointerDown, { passive: true })
    document.addEventListener('mouseleave', onPointerLeave)

    let paused = false
    const onVisibility = () => {
      paused = document.hidden
    }
    document.addEventListener('visibilitychange', onVisibility)

    let lastTime = performance.now()
    let rafId = 0

    const renderFrame = (now: number) => {
      rafId = window.requestAnimationFrame(renderFrame)
      if (paused) {
        lastTime = now
        return
      }

      // 帧率无关时间步长（60fps 下 dt ≈ 1，120fps 下 dt ≈ 0.5），杜绝高刷屏发抖或掉帧卡顿
      const dt = Math.min(2, Math.max(0.2, (now - lastTime) / 16.6667))
      lastTime = now

      ctx.clearRect(0, 0, width, height)
      ctx.lineCap = 'round'

      // 平滑淡入/淡出鼠标场能量 + 指数惯性插值
      const energyStep = 1 - Math.exp(-0.14 * dt)
      pointer.energy += ((pointer.active ? 1 : 0) - pointer.energy) * energyStep

      const follow = 1 - Math.exp(-0.22 * dt)
      if (pointer.active) {
        const nextX = pointer.x + (pointer.targetX - pointer.x) * follow
        const nextY = pointer.y + (pointer.targetY - pointer.y) * follow
        pointer.vx = (nextX - pointer.x) / dt
        pointer.vy = (nextY - pointer.y) / dt
        pointer.x = nextX
        pointer.y = nextY
      } else {
        const velDecay = Math.pow(0.86, dt)
        pointer.vx *= velDecay
        pointer.vy *= velDecay
      }

      // 更新隐形点击波动环
      for (let i = pulses.length - 1; i >= 0; i -= 1) {
        const pulse = pulses[i]!
        pulse.radius += 8.5 * dt
        pulse.strength *= Math.pow(0.955, dt)
        if (pulse.radius >= pulse.maxRadius || pulse.strength < 0.03) {
          pulses.splice(i, 1)
        }
      }

      const activePalette = themeRef.current === 'dark' ? DARK_PALETTE : LIGHT_PALETTE
      const sigma = width < 640 ? 115 : 148
      const twoSigmaSq = 2 * sigma * sigma
      const cutoffDist = sigma * 2.55
      const springK = 0.022
      const damping = Math.pow(0.89, dt)
      const angleFollow = 1 - Math.exp(-0.1 * dt)
      const centerX = width * 0.5
      const centerY = height * 0.46

      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i]!

        // 缓慢双谐波呼吸漂移
        const driftX = reducedMotion
          ? 0
          : Math.cos(now * p.speedA + p.phaseA) * p.driftAmp +
            Math.sin(now * p.speedB + p.phaseB) * (p.driftAmp * 0.35)
        const driftY = reducedMotion
          ? 0
          : Math.sin(now * p.speedA * 0.92 + p.phaseB) * p.driftAmp +
            Math.cos(now * p.speedB * 1.08 + p.phaseA) * (p.driftAmp * 0.35)

        const targetX = p.homeX + driftX
        const targetY = p.homeY + driftY

        // 1. 临界阻尼胡克回弹（无生硬回弹抖动，丝滑复位）
        let ax = (targetX - p.x) * springK
        let ay = (targetY - p.y) * springK

        let fieldWeight = 0

        // 2. 高斯柔和失重张力场（随景深分级响应 + 轻微切向流 + 鼠标尾流拖拽）
        if (pointer.energy > 0.01 && !reducedMotion) {
          const dx = p.x - pointer.x
          const dy = p.y - pointer.y
          const distSq = dx * dx + dy * dy
          if (distSq < cutoffDist * cutoffDist) {
            const dist = Math.sqrt(distSq) || 0.001
            const gauss = Math.exp(-distSq / twoSigmaSq) * pointer.energy
            fieldWeight = gauss
            const nx = dx / dist
            const ny = dy / dist
            const tx = -ny
            const ty = nx
            const depthScale = 0.55 + p.depth * 0.65

            // 越靠近中心越柔顺推开，外围轻度环流牵引，形成顺滑的失重张力口袋
            const repel = gauss * 1.95 * depthScale
            const swirl = gauss * 0.34 * depthScale
            const wake = gauss * 0.095 * depthScale
            ax += nx * repel + tx * swirl + pointer.vx * wake
            ay += ny * repel + ty * swirl + pointer.vy * wake
          }
        }

        // 3. 点击扩散柔和波推力
        for (let w = 0; w < pulses.length; w += 1) {
          const pulse = pulses[w]!
          const pdx = p.x - pulse.x
          const pdy = p.y - pulse.y
          const pDist = Math.hypot(pdx, pdy) || 0.001
          const band = Math.abs(pDist - pulse.radius)
          if (band < 46) {
            const wave = Math.cos((band / 46) * (Math.PI * 0.5)) * pulse.strength * 2.4 * p.depth
            ax += (pdx / pDist) * wave
            ay += (pdy / pDist) * wave
          }
        }

        p.vx = (p.vx + ax * dt) * damping
        p.vy = (p.vy + ay * dt) * damping
        p.x += p.vx * dt
        p.y += p.vy * dt

        const displacement = Math.hypot(p.x - targetX, p.y - targetY)
        const tension = Math.min(1, displacement / 44)

        // 角度丝滑追踪张力方向（低速时围绕画面中心形成优雅轨道流向）
        const ambientAngle =
          Math.atan2(p.homeY - centerY, p.homeX - centerX) +
          Math.PI * 0.5 +
          Math.sin(now * 0.00035 + p.phaseA) * 0.28
        const desiredAngle =
          fieldWeight > 0.03
            ? Math.atan2(p.y - pointer.y, p.x - pointer.x) + Math.PI * 0.12
            : ambientAngle

        let dAngle = desiredAngle - p.angle
        while (dAngle > Math.PI) dAngle -= Math.PI * 2
        while (dAngle < -Math.PI) dAngle += Math.PI * 2
        p.angle += dAngle * (angleFollow + fieldWeight * 0.14)

        const len = p.baseLen + tension * 8.5
        const half = len * 0.5
        const cosA = Math.cos(p.angle)
        const sinA = Math.sin(p.angle)

        ctx.globalAlpha = Math.min(0.92, p.baseAlpha + tension * 0.36 + fieldWeight * 0.24)
        ctx.strokeStyle = activePalette[p.colorIndex]!
        ctx.lineWidth = p.thickness + tension * 0.45
        ctx.beginPath()
        ctx.moveTo(p.x - cosA * half, p.y - sinA * half)
        ctx.lineTo(p.x + cosA * half, p.y + sinA * half)
        ctx.stroke()
      }

      ctx.globalAlpha = 1
    }

    rafId = window.requestAnimationFrame(renderFrame)

    return () => {
      window.cancelAnimationFrame(rafId)
      resizeObserver.disconnect()
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('mouseleave', onPointerLeave)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />
}
