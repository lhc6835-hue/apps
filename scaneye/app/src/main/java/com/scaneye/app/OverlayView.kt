package com.scaneye.app

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.view.View

/**
 * 다른 앱 위에 겹쳐 그리는 투명한 화면.
 * 터치는 그대로 아래 앱으로 통과돼요.
 */
class OverlayView(context: Context) : View(context) {

    private class Obj(val rect: RectF, val label: String)
    private class Txt(val rect: RectF, val text: String)

    private var objects: List<Obj> = emptyList()
    private var texts: List<Txt> = emptyList()
    private var scene: String? = null
    private var status: String? = null

    private val density = resources.displayMetrics.density
    private fun dp(v: Float) = v * density

    private val green = Color.parseColor("#22E06B")

    private val boxPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = green
        strokeWidth = dp(1.5f)
    }
    private val cornerPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = green
        strokeWidth = dp(3.5f)
        strokeCap = Paint.Cap.SQUARE
    }
    private val tintPaint = Paint().apply { color = Color.argb(28, 34, 224, 107) }
    private val chipPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = green }
    private val chipText = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#04210F")
        textSize = dp(12.5f)
        typeface = Typeface.DEFAULT_BOLD
    }

    private val transBg = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(235, 12, 20, 15) }
    private val transBorder = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = green
        strokeWidth = dp(1f)
    }
    private val transText = TextPaint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE }

    private val barBg = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.argb(200, 8, 14, 10) }
    private val barText = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        color = green
        textSize = dp(13f)
        typeface = Typeface.DEFAULT_BOLD
    }
    private val statusText = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.parseColor("#FFD54F")
        textSize = dp(12f)
    }

    /** 번역이 원문을 덮고 있는지. 덮고 있으면 다음 캡처 전에 잠깐 숨겨야 원문을 읽을 수 있어요. */
    val coversContent: Boolean get() = texts.isNotEmpty()

    private val loc = IntArray(2)

    /**
     * 결과를 화면 좌표로 바꿔서 그려요.
     * [sx], [sy]는 캡처 Bitmap → 실제 화면 배율이에요.
     */
    fun show(result: ScanResult, sx: Float, sy: Float) {
        objects = result.objects.map {
            Obj(
                RectF(it.box.left * sx, it.box.top * sy, it.box.right * sx, it.box.bottom * sy),
                "${it.name} ${(it.confidence * 100).toInt()}%"
            )
        }
        texts = result.texts.map {
            Txt(RectF(it.box.left * sx, it.box.top * sy, it.box.right * sx, it.box.bottom * sy), it.translated)
        }
        scene = if (result.scene.isEmpty()) null else result.scene.joinToString(" · ")
        status = result.status
        invalidate()
    }

    fun clear() {
        objects = emptyList()
        texts = emptyList()
        scene = null
        status = null
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        // 오버레이 창이 화면 맨 위(0,0)에서 시작하지 않을 수도 있어서 위치를 맞춰요
        getLocationOnScreen(loc)
        canvas.save()
        canvas.translate(-loc[0].toFloat(), -loc[1].toFloat())

        for (t in texts) drawTranslation(canvas, t)
        for (o in objects) drawObject(canvas, o)

        canvas.restore()
        drawTopBar(canvas)
    }

    private fun drawObject(canvas: Canvas, o: Obj) {
        val r = o.rect
        canvas.drawRect(r, tintPaint)
        canvas.drawRect(r, boxPaint)

        // CCTV 느낌의 모서리 꺾쇠
        val len = minOf(dp(18f), r.width() / 3, r.height() / 3)
        canvas.drawLine(r.left, r.top, r.left + len, r.top, cornerPaint)
        canvas.drawLine(r.left, r.top, r.left, r.top + len, cornerPaint)
        canvas.drawLine(r.right, r.top, r.right - len, r.top, cornerPaint)
        canvas.drawLine(r.right, r.top, r.right, r.top + len, cornerPaint)
        canvas.drawLine(r.left, r.bottom, r.left + len, r.bottom, cornerPaint)
        canvas.drawLine(r.left, r.bottom, r.left, r.bottom - len, cornerPaint)
        canvas.drawLine(r.right, r.bottom, r.right - len, r.bottom, cornerPaint)
        canvas.drawLine(r.right, r.bottom, r.right, r.bottom - len, cornerPaint)

        // 이름표: 박스 위에, 자리가 없으면 박스 안쪽 위에
        val padH = dp(6f)
        val chipH = dp(20f)
        val w = chipText.measureText(o.label) + padH * 2
        var top = r.top - chipH - dp(2f)
        if (top < dp(28f)) top = r.top + dp(2f)
        val chip = RectF(r.left, top, r.left + w, top + chipH)
        canvas.drawRoundRect(chip, dp(4f), dp(4f), chipPaint)
        val baseline = chip.centerY() - (chipText.descent() + chipText.ascent()) / 2
        canvas.drawText(o.label, chip.left + padH, baseline, chipText)
    }

    private fun drawTranslation(canvas: Canvas, t: Txt) {
        val r = t.rect
        val width = maxOf(r.width(), dp(60f)).toInt()
        val pad = dp(3f)
        val inner = (width - pad * 2).toInt().coerceAtLeast(1)

        // 원문 칸에 맞게 글자 크기를 줄여가며 맞춰요
        var size = (r.height() * 0.75f).coerceIn(dp(10f), dp(22f))
        var layout = buildLayout(t.text, inner, size)
        while (layout.height > r.height() - pad * 2 && size > dp(10f)) {
            size -= dp(1f)
            layout = buildLayout(t.text, inner, size)
        }

        val bgH = maxOf(r.height(), layout.height + pad * 2)
        val bg = RectF(r.left, r.top, r.left + width, r.top + bgH)
        canvas.drawRoundRect(bg, dp(3f), dp(3f), transBg)
        canvas.drawRoundRect(bg, dp(3f), dp(3f), transBorder)
        canvas.save()
        canvas.translate(bg.left + pad, bg.top + (bgH - layout.height) / 2)
        layout.draw(canvas)
        canvas.restore()
    }

    private fun buildLayout(text: String, width: Int, size: Float): StaticLayout {
        transText.textSize = size
        return StaticLayout.Builder.obtain(text, 0, text.length, transText, width)
            .setAlignment(Layout.Alignment.ALIGN_NORMAL)
            .setLineSpacing(0f, 1f)
            .setIncludePad(false)
            .build()
    }

    /** 위쪽 상태 표시줄: 장면 설명 + 모델 다운로드 상태 */
    private fun drawTopBar(canvas: Canvas) {
        val line1 = "● AI 스캔" + (scene?.let { "  |  $it" } ?: "")
        val line2 = status
        val padH = dp(10f)
        val lineH = dp(18f)
        val h = lineH * (if (line2 != null) 2 else 1) + dp(8f)
        val w = maxOf(barText.measureText(line1), line2?.let { statusText.measureText(it) } ?: 0f) + padH * 2
        val maxW = width - dp(16f)
        val bw = minOf(w, maxW)
        val left = (width - bw) / 2
        val top = topInset()
        val bg = RectF(left, top, left + bw, top + h)
        canvas.drawRoundRect(bg, dp(10f), dp(10f), barBg)
        canvas.save()
        canvas.clipRect(bg)
        canvas.drawText(line1, left + padH, top + dp(4f) + lineH - dp(4.5f), barText)
        if (line2 != null) canvas.drawText(line2, left + padH, top + dp(4f) + lineH * 2 - dp(4.5f), statusText)
        canvas.restore()
    }

    /** 상태바 아래쪽에 붙여요 */
    private fun topInset(): Float {
        getLocationOnScreen(loc)
        val id = resources.getIdentifier("status_bar_height", "dimen", "android")
        val sb = if (id > 0) resources.getDimensionPixelSize(id) else dp(24f).toInt()
        return maxOf(0f, sb - loc[1].toFloat()) + dp(4f)
    }
}
