package com.winetime.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Shader
import kotlin.math.max
import kotlin.math.sqrt

/** 남은 비율(0~1)만큼 와인이 담긴 와인잔 그림을 만든다. */
object GlassRenderer {
    private const val PIVOT = 0.6f      // 잔이 가장 넓은 높이(아래에서부터 비율)
    private const val MAX_FILL = 0.8f   // 가득 찼을 때 와인 높이(잔 높이 대비)
    private const val N = 120

    /** t: 잔 바닥(0) ~ 입구(1). 그 높이에서 잔 반폭(최대 1). */
    private fun hw(t: Float): Float =
        if (t < PIVOT) {
            val u = (PIVOT - t) / PIVOT
            sqrt(max(0f, 1f - u * u))
        } else {
            val u = (t - PIVOT) / (1f - PIVOT)
            1f - 0.12f * u * u
        }

    /** 부피(단면적 ∝ 반폭²) 기준으로 비율에 맞는 수면 높이를 찾는다. */
    private fun levelFor(fraction: Float): Float {
        val steps = 400
        val cum = FloatArray(steps + 1)
        for (i in 1..steps) {
            val tm = MAX_FILL * (i - 0.5f) / steps
            val r = hw(tm)
            cum[i] = cum[i - 1] + r * r
        }
        val target = fraction * cum[steps]
        for (i in 1..steps) {
            if (cum[i] >= target) {
                val seg = cum[i] - cum[i - 1]
                val part = if (seg > 0) (target - cum[i - 1]) / seg else 0f
                return MAX_FILL * (i - 1 + part) / steps
            }
        }
        return MAX_FILL
    }

    fun render(w: Int, h: Int, fraction: Float): Bitmap {
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        val cx = w / 2f
        val bw = w * 0.40f
        val top = h * 0.05f
        val bottom = h * 0.60f
        val bowlH = bottom - top
        val stroke = max(2f, w * 0.014f)
        fun y(t: Float) = bottom - t * bowlH

        // 잔 몸통
        val bowl = Path().apply {
            moveTo(cx - bw * hw(1f), y(1f))
            for (i in N downTo 0) { val t = i / N.toFloat(); lineTo(cx - bw * hw(t), y(t)) }
            for (i in 0..N) { val t = i / N.toFloat(); lineTo(cx + bw * hw(t), y(t)) }
        }
        val glassFill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(30, 255, 255, 255) }
        c.drawPath(Path(bowl).apply { close() }, glassFill)

        // 와인
        val f = fraction.coerceIn(0f, 1f)
        if (f > 0.002f) {
            val level = levelFor(f)
            val inner = bw - stroke * 0.9f
            val wine = Path().apply {
                moveTo(cx - inner * hw(level), y(level))
                for (i in N downTo 0) { val t = level * i / N; lineTo(cx - inner * hw(t), y(t)) }
                for (i in 0..N) { val t = level * i / N; lineTo(cx + inner * hw(t), y(t)) }
                close()
            }
            val winePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                shader = LinearGradient(
                    0f, y(level), 0f, bottom,
                    Color.rgb(0xC2, 0x26, 0x3F), Color.rgb(0x5E, 0x0B, 0x1C),
                    Shader.TileMode.CLAMP,
                )
            }
            c.drawPath(wine, winePaint)

            val sw = inner * hw(level)
            if (sw > stroke * 2) {
                val sh = max(stroke, sw * 0.16f)
                val surface = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.rgb(0xD9, 0x47, 0x5F) }
                c.drawOval(RectF(cx - sw, y(level) - sh / 2, cx + sw, y(level) + sh / 2), surface)
            }
        }

        // 잔 테두리
        val line = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = stroke
            color = Color.argb(225, 255, 255, 255)
            strokeJoin = Paint.Join.ROUND
        }
        c.drawPath(bowl, line)
        val rimW = bw * hw(1f)
        val rimH = bw * 0.10f
        c.drawOval(RectF(cx - rimW, y(1f) - rimH / 2, cx + rimW, y(1f) + rimH / 2), line)

        // 반짝임
        val shine = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = stroke * 1.6f
            strokeCap = Paint.Cap.ROUND
            color = Color.argb(110, 255, 255, 255)
        }
        val shinePath = Path().apply {
            moveTo(cx - bw * 0.72f * hw(0.88f), y(0.88f))
            for (i in 1..30) {
                val t = 0.88f - 0.5f * i / 30f
                lineTo(cx - bw * 0.72f * hw(t), y(t))
            }
        }
        c.drawPath(shinePath, shine)

        // 다리와 받침
        val solid = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(215, 255, 255, 255) }
        val stemW = w * 0.028f
        c.drawRect(cx - stemW, bottom - stroke, cx + stemW, h * 0.89f, solid)
        val baseRect = RectF(cx - w * 0.26f, h * 0.875f, cx + w * 0.26f, h * 0.945f)
        c.drawOval(baseRect, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(60, 255, 255, 255) })
        c.drawOval(baseRect, line)

        return bmp
    }
}
