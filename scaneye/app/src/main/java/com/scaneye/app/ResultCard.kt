package com.scaneye.app

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast

/** AI 답을 보여주는 카드. ✕로 닫고, 복사도 할 수 있어요. */
class ResultCard(context: Context, private val onClose: () -> Unit) : LinearLayout(context) {

    private val d = resources.displayMetrics.density
    private fun dp(v: Float) = (v * d).toInt()

    private val green = Color.parseColor("#22E06B")
    private val ink = Color.parseColor("#EAF5EE")
    private val muted = Color.parseColor("#8FA597")

    private val title = TextView(context).apply {
        setTextColor(ink)
        textSize = 17f
        typeface = Typeface.DEFAULT_BOLD
    }
    private val copyBtn = textButton("복사")
    private val closeBtn = textButton("✕")
    private val body = LinearLayout(context).apply { orientation = VERTICAL }
    private val scroll = MaxHeightScrollView(context).apply { addView(body) }
    private val meta = TextView(context).apply {
        setTextColor(muted)
        textSize = 11f
        setPadding(0, dp(8f), 0, 0)
    }

    private var copyText = ""

    init {
        orientation = VERTICAL
        setPadding(dp(16f), dp(12f), dp(12f), dp(12f))
        background = GradientDrawable().apply {
            setColor(Color.argb(245, 14, 22, 17))
            cornerRadius = 16f * d
            setStroke(dp(1.5f), green)
        }
        elevation = 8f * d

        val header = LinearLayout(context).apply {
            orientation = HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            addView(View(context).apply {
                background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(green) }
            }, LayoutParams(dp(8f), dp(8f)).apply { marginEnd = dp(8f) })
            addView(title, LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
            addView(copyBtn)
            addView(closeBtn)
        }
        addView(header)
        addView(scroll, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT).apply { topMargin = dp(6f) })
        addView(meta)

        closeBtn.setOnClickListener { onClose() }
        copyBtn.setOnClickListener {
            if (copyText.isBlank()) return@setOnClickListener
            val cm = context.getSystemService(ClipboardManager::class.java)
            cm.setPrimaryClip(ClipData.newPlainText("스캔아이", copyText))
            Toast.makeText(context, "복사했어요", Toast.LENGTH_SHORT).show()
        }
    }

    private fun textButton(label: String) = TextView(context).apply {
        text = label
        setTextColor(green)
        textSize = 15f
        typeface = Typeface.DEFAULT_BOLD
        setPadding(dp(10f), dp(6f), dp(10f), dp(6f))
    }

    private fun para(text: String, size: Float, color: Int, bold: Boolean = false, top: Float = 6f): TextView =
        TextView(context).apply {
            this.text = text
            textSize = size
            setTextColor(color)
            if (bold) typeface = Typeface.DEFAULT_BOLD
            setLineSpacing(0f, 1.2f)
            setTextIsSelectable(false)
            setPadding(0, dp(top), 0, 0)
        }

    fun setMaxBodyHeight(px: Int) {
        scroll.maxHeight = px
        scroll.requestLayout()
    }

    fun showLoading(providerLabel: String) {
        title.text = "보는 중…"
        body.removeAllViews()
        body.addView(para("$providerLabel 에게 물어보고 있어요", 14f, muted, top = 2f))
        meta.visibility = GONE
        copyBtn.visibility = GONE
        copyText = ""
    }

    fun showAnswer(a: AiAnswer, metaText: String) {
        title.text = a.name
        body.removeAllViews()
        val copy = StringBuilder(a.name)

        if (a.translation.isNotBlank()) {
            body.addView(para("번역", 12f, green, bold = true, top = 2f))
            body.addView(para(a.translation, 16f, Color.WHITE, top = 2f))
            if (a.text.isNotBlank()) body.addView(para(a.text, 12f, muted, top = 2f))
            copy.append("\n\n").append(a.translation)
        } else if (a.text.isNotBlank()) {
            body.addView(para("“${a.text}”", 13f, muted, top = 2f))
        }
        if (a.description.isNotBlank()) {
            body.addView(para(a.description, 14.5f, ink, top = if (body.childCount > 0) 10f else 2f))
            copy.append("\n\n").append(a.description)
        }

        copyText = copy.toString()
        copyBtn.visibility = VISIBLE
        meta.text = metaText
        meta.visibility = VISIBLE
        scroll.scrollTo(0, 0)
    }

    fun showError(message: String) {
        title.text = "잘 안 됐어요"
        body.removeAllViews()
        body.addView(para(message, 14f, Color.parseColor("#FFB4A8"), top = 2f))
        meta.visibility = GONE
        copyBtn.visibility = GONE
        copyText = ""
    }

    /** 높이에 상한이 있는 스크롤 */
    class MaxHeightScrollView(context: Context) : ScrollView(context) {
        var maxHeight = 1 shl 28
        override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
            val hs = MeasureSpec.makeMeasureSpec(maxHeight, MeasureSpec.AT_MOST)
            super.onMeasure(widthMeasureSpec, hs)
        }
    }
}
