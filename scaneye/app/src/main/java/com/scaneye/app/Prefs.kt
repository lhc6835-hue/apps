package com.scaneye.app

import android.content.Context

/** 앱 설정. API 키는 이 폰 안에만 저장돼요. */
class Prefs(context: Context) {
    private val sp = context.applicationContext.getSharedPreferences("scaneye", Context.MODE_PRIVATE)

    var provider: String
        get() = sp.getString("provider", GEMINI) ?: GEMINI
        set(v) = sp.edit().putString("provider", v).apply()

    fun key(p: String = provider): String = sp.getString("key_$p", "") ?: ""
    fun setKey(p: String, v: String) = sp.edit().putString("key_$p", v.trim()).apply()

    /** 직접 적은 모델 이름 (비어 있으면 기본값) */
    fun customModel(p: String): String = sp.getString("model_$p", "") ?: ""
    fun setCustomModel(p: String, v: String) = sp.edit().putString("model_$p", v.trim()).apply()
    fun model(p: String = provider): String = customModel(p).ifBlank { defaultModel(p) }

    /** 매번 같이 보낼 사용자 요청 (예: "가격대도 알려줘") */
    var extra: String
        get() = sp.getString("extra", "") ?: ""
        set(v) = sp.edit().putString("extra", v).apply()

    var bubbleX: Int
        get() = sp.getInt("bx", -1)
        set(v) = sp.edit().putInt("bx", v).apply()
    var bubbleY: Int
        get() = sp.getInt("by", -1)
        set(v) = sp.edit().putInt("by", v).apply()

    companion object {
        const val GEMINI = "gemini"
        const val OPENAI = "openai"
        const val CLAUDE = "claude"

        fun defaultModel(p: String) = when (p) {
            OPENAI -> "gpt-5-mini"
            CLAUDE -> "claude-haiku-5-5"
            else -> "gemini-flash-latest"
        }

        fun label(p: String) = when (p) {
            OPENAI -> "ChatGPT"
            CLAUDE -> "Claude"
            else -> "Gemini"
        }

        fun keyUrl(p: String) = when (p) {
            OPENAI -> "https://platform.openai.com/api-keys"
            CLAUDE -> "https://console.anthropic.com/settings/keys"
            else -> "https://aistudio.google.com/apikey"
        }
    }
}
