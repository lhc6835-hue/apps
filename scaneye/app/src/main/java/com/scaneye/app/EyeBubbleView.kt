package com.scaneye.app

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.view.View
import android.view.animation.LinearInterpolator

/**
 * 끌고 다니는 눈 아이콘. 가운데가 비어 있어서 아래에 뭐가 있는지 보여요.
 * 분석 중에는 바깥 링이 돌아가요.
 */
class EyeBubbleView(context: Context) : View(context) {

    private val d = resources.displayMetrics.density
    private fun dp(v: Float) = v * d

    private val green = Color.parseColor("#22E06B")

    private val shadow = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = Color.argb(110, 0, 0, 0)
        strokeWidth = dp(6f)
    }
    private val ring = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = green
        strokeWidth = dp(3f)
    }
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(40, 34, 224, 107) }
    private val eyeStroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = Color.WHITE
        strokeWidth = dp(2f)
    }
    private val eyeShadow = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = Color.argb(120, 0, 0, 0)
        strokeWidth = dp(4f)
    }
    private val pupil = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = green }
    private val spin = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = Color.WHITE
        strokeWidth = dp(3f)
        strokeCap = Paint.Cap.ROUND
    }

    private val eye = Path()
    private val arc = RectF()

    var busy = false
        set(v) {
            field = v
            if (v) spinner.start() else spinner.cancel()
            invalidate()
        }

    /** 끄는 중엔 조금 크게 */
    var lifted = false
        set(v) {
            field = v
            animate().scaleX(if (v) 1.15f else 1f).scaleY(if (v) 1.15f else 1f).setDuration(120).start()
        }

    private var angle = 0f
    private val spinner = ValueAnimator.ofFloat(0f, 360f).apply {
        duration = 900
        repeatCount = ValueAnimator.INFINITE
        interpolator = LinearInterpolator()
        addUpdateListener { angle = it.animatedValue as Float; invalidate() }
    }

    override fun onDraw(canvas: Canvas) {
        val cx = width / 2f
        val cy = height / 2f
        val r = minOf(cx, cy) - dp(5f)

        canvas.drawCircle(cx, cy, r, fill)
        canvas.drawCircle(cx, cy, r, shadow)
        canvas.drawCircle(cx, cy, r, ring)

        // 눈 모양
        val ew = r * 0.62f
        val eh = r * 0.42f
        eye.reset()
        eye.moveTo(cx - ew, cy)
        eye.quadTo(cx, cy - eh * 1.6f, cx + ew, cy)
        eye.quadTo(cx, cy + eh * 1.6f, cx - ew, cy)
        eye.close()
        canvas.drawPath(eye, eyeShadow)
        canvas.drawPath(eye, eyeStroke)
        canvas.drawCircle(cx, cy, r * 0.17f, pupil)

        if (busy) {
            arc.set(cx - r, cy - r, cx + r, cy + r)
            canvas.drawArc(arc, angle, 90f, false, spin)
        }
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        if (busy && !spinner.isStarted) spinner.start()
    }

    override fun onDetachedFromWindow() {
        spinner.cancel()
        super.onDetachedFromWindow()
    }
}
