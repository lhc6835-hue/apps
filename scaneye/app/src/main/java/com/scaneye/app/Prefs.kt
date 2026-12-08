package com.scaneye.app

import android.content.Context

/** 앱 설정. 스캔 루프가 매 프레임 다시 읽어서 스캔 중에 바꿔도 바로 적용돼요. */
class Prefs(context: Context) {
    private val sp = context.applicationContext.getSharedPreferences("scaneye", Context.MODE_PRIVATE)

    var objects: Boolean
        get() = sp.getBoolean("objects", true)
        set(v) = sp.edit().putBoolean("objects", v).apply()

    var scene: Boolean
        get() = sp.getBoolean("scene", true)
        set(v) = sp.edit().putBoolean("scene", v).apply()

    var translate: Boolean
        get() = sp.getBoolean("translate", true)
        set(v) = sp.edit().putBoolean("translate", v).apply()

    /** "latin" | "ja" | "zh" */
    var script: String
        get() = sp.getString("script", SCRIPT_LATIN) ?: SCRIPT_LATIN
        set(v) = sp.edit().putString("script", v).apply()

    /** 프레임 사이 쉬는 시간(ms) */
    var intervalMs: Long
        get() = sp.getLong("interval", INTERVAL_NORMAL)
        set(v) = sp.edit().putLong("interval", v).apply()

    companion object {
        const val SCRIPT_LATIN = "latin"
        const val SCRIPT_JA = "ja"
        const val SCRIPT_ZH = "zh"

        const val INTERVAL_FAST = 250L
        const val INTERVAL_NORMAL = 700L
        const val INTERVAL_SLOW = 2000L
    }
}
