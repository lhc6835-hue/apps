package com.scaneye.app

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.view.View

/** AI가 찾은 대상에 초록 CCTV 박스를 그려요. 터치는 아래 앱으로 통과돼요. */
class BoxOverlayView(context: Context) : View(context) {

    private val d = resources.displayMetrics.density
    private fun dp(v: Float) = v * d

    private val green = Color.parseColor("#22E06B")
    private val box = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = green
        strokeWidth = dp(2f)
    }
    private val corner = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = green
        strokeWidth = dp(4.5f)
        strokeCap = Paint.Cap.SQUARE
    }
    private val tint = Paint().apply { color = Color.argb(30, 34, 224, 107) }

    /** 화면 좌표 */
    private var rect: RectF? = null
    private val loc = IntArray(2)

    fun show(r: RectF?) {
        rect = r
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        val r = rect ?: return
        getLocationOnScreen(loc)
        canvas.save()
        canvas.translate(-loc[0].toFloat(), -loc[1].toFloat())

        canvas.drawRect(r, tint)
        canvas.drawRect(r, box)
        val len = minOf(dp(22f), r.width() / 3, r.height() / 3)
        canvas.drawLine(r.left, r.top, r.left + len, r.top, corner)
        canvas.drawLine(r.left, r.top, r.left, r.top + len, corner)
        canvas.drawLine(r.right, r.top, r.right - len, r.top, corner)
        canvas.drawLine(r.right, r.top, r.right, r.top + len, corner)
        canvas.drawLine(r.left, r.bottom, r.left + len, r.bottom, corner)
        canvas.drawLine(r.left, r.bottom, r.left, r.bottom - len, corner)
        canvas.drawLine(r.right, r.bottom, r.right - len, r.bottom, corner)
        canvas.drawLine(r.right, r.bottom, r.right, r.bottom - len, corner)
        canvas.restore()
    }
}
