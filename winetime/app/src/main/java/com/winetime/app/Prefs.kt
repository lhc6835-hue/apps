package com.winetime.app

import android.content.Context
import java.security.MessageDigest
import java.time.LocalDate

/** 앱 설정 저장소. 하루 단위 값(보너스, 경고 기록)은 날짜가 바뀌면 자동으로 초기화된다. */
class Prefs(context: Context) {
    private val sp = context.applicationContext.getSharedPreferences("winetime", Context.MODE_PRIVATE)

    private fun today(): String = LocalDate.now().toString()

    var limitMinutes: Int
        get() = sp.getInt("limit_minutes", 120)
        set(v) {
            sp.edit().putInt("limit_minutes", v.coerceAtLeast(5)).apply()
            clearWarnings()
        }

    var bonusMinutesToday: Int
        get() = if (sp.getString("bonus_date", null) == today()) sp.getInt("bonus_minutes", 0) else 0
        set(v) {
            sp.edit().putString("bonus_date", today()).putInt("bonus_minutes", v.coerceAtLeast(0)).apply()
            clearWarnings()
        }

    val effectiveLimitMinutes: Int get() = limitMinutes + bonusMinutesToday

    var lockEnabled: Boolean
        get() = sp.getBoolean("lock_enabled", true)
        set(v) = sp.edit().putBoolean("lock_enabled", v).apply()

    fun hasPin(): Boolean = sp.getString("pin_hash", null) != null
    fun setPin(pin: String) = sp.edit().putString("pin_hash", hash(pin)).apply()
    fun checkPin(pin: String): Boolean = sp.getString("pin_hash", null) == hash(pin)

    private fun hash(s: String): String =
        MessageDigest.getInstance("SHA-256")
            .digest("winetime:$s".toByteArray())
            .joinToString("") { "%02x".format(it) }

    /** 오늘 이미 보낸 경고(남은 분 기준). 0은 "다 마셨어요" 알림. */
    private fun warned(): Set<String> =
        if (sp.getString("warn_date", null) == today()) sp.getStringSet("warned", emptySet()) ?: emptySet()
        else emptySet()

    fun wasWarned(threshold: Int): Boolean = threshold.toString() in warned()

    fun markWarned(thresholds: Collection<Int>) {
        val set = warned().toMutableSet()
        thresholds.forEach { set.add(it.toString()) }
        sp.edit().putString("warn_date", today()).putStringSet("warned", set).apply()
    }

    fun clearWarnings() {
        sp.edit().remove("warned").remove("warn_date").apply()
    }
}
