package com.winetime.app

import android.app.AppOpsManager
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.PowerManager
import android.os.Process
import java.time.LocalDate
import java.time.ZoneId

/**
 * 오늘 0시부터 지금까지 폰을 "실제로" 쓴 시간을 계산한다.
 * 앱이 화면 앞에 나와 있던 시간을 합치고, 홈 화면(런처)·잠금 화면·꺼진 화면은 빼고 센다.
 */
object UsageTracker {
    private const val RESUMED = 1          // ACTIVITY_RESUMED / MOVE_TO_FOREGROUND
    private const val PAUSED = 2           // ACTIVITY_PAUSED / MOVE_TO_BACKGROUND
    private const val STOPPED = 23         // ACTIVITY_STOPPED
    private const val SCREEN_OFF = 16      // SCREEN_NON_INTERACTIVE
    private const val KEYGUARD_SHOWN = 17

    fun hasPermission(ctx: Context): Boolean {
        val appOps = ctx.getSystemService(AppOpsManager::class.java)
        val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            appOps.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), ctx.packageName)
        } else {
            @Suppress("DEPRECATION")
            appOps.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), ctx.packageName)
        }
        return if (mode == AppOpsManager.MODE_DEFAULT) {
            ctx.checkSelfPermission(android.Manifest.permission.PACKAGE_USAGE_STATS) == PackageManager.PERMISSION_GRANTED
        } else {
            mode == AppOpsManager.MODE_ALLOWED
        }
    }

    private fun excludedPackages(ctx: Context): Set<String> {
        val set = mutableSetOf(ctx.packageName, "com.android.systemui")
        val home = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
        ctx.packageManager.queryIntentActivities(home, 0).forEach { set.add(it.activityInfo.packageName) }
        return set
    }

    fun usedMillisToday(ctx: Context): Long {
        val usm = ctx.getSystemService(UsageStatsManager::class.java) ?: return 0L
        val now = System.currentTimeMillis()
        val dayStart = LocalDate.now().atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()
        val excluded = excludedPackages(ctx)
        val events = usm.queryEvents(dayStart, now) ?: return 0L
        val e = UsageEvents.Event()

        var total = 0L
        var openAt = -1L
        var current: String? = null
        var sawActivity = false

        fun close(t: Long) {
            if (openAt >= 0) total += (t - openAt).coerceAtLeast(0)
            openAt = -1
            current = null
        }

        while (events.hasNextEvent()) {
            events.getNextEvent(e)
            val t = e.timeStamp
            when (e.eventType) {
                RESUMED -> {
                    sawActivity = true
                    val p = e.packageName
                    if (p in excluded) {
                        close(t)
                    } else {
                        if (openAt < 0) openAt = t
                        current = p
                    }
                }
                PAUSED, STOPPED -> {
                    val p = e.packageName
                    if (!sawActivity) {
                        // 자정 전부터 켜져 있던 앱: 0시부터 센다
                        sawActivity = true
                        if (p !in excluded) total += (t - dayStart).coerceAtLeast(0)
                    } else if (p == current) {
                        close(t)
                    }
                }
                SCREEN_OFF, KEYGUARD_SHOWN -> close(t)
            }
        }
        val pm = ctx.getSystemService(PowerManager::class.java)
        if (openAt >= 0 && pm?.isInteractive == true) total += now - openAt
        return total.coerceAtLeast(0)
    }
}

/** 위젯과 화면에 보여줄 현재 상태. */
data class WineState(
    val hasPermission: Boolean,
    val usedMs: Long,
    val limitMs: Long,
) {
    val remainingMs: Long get() = (limitMs - usedMs).coerceAtLeast(0)
    val fraction: Float get() = if (limitMs <= 0) 0f else remainingMs.toFloat() / limitMs
    val isEmpty: Boolean get() = hasPermission && remainingMs <= 0
    /** 남은 분(올림) */
    val remainingMinutes: Long get() = (remainingMs + 59_999) / 60_000

    companion object {
        fun compute(ctx: Context): WineState {
            val prefs = Prefs(ctx)
            val limitMs = prefs.effectiveLimitMinutes * 60_000L
            if (!UsageTracker.hasPermission(ctx)) return WineState(false, 0, limitMs)
            return WineState(true, UsageTracker.usedMillisToday(ctx), limitMs)
        }
    }
}

object TimeText {
    fun minutes(total: Long): String {
        val h = total / 60
        val m = total % 60
        return when {
            h > 0 && m > 0 -> "${h}시간 ${m}분"
            h > 0 -> "${h}시간"
            else -> "${m}분"
        }
    }

    fun headline(s: WineState): String = when {
        !s.hasPermission -> "설정 필요"
        s.isEmpty -> "다 마셨어요"
        else -> minutes(s.remainingMinutes)
    }

    fun subline(s: WineState): String = when {
        !s.hasPermission -> "눌러서 권한을 허용해 주세요"
        s.isEmpty -> "내일 0시에 다시 채워져요"
        else -> "남았어요 · ${minutes(s.limitMs / 60_000)} 중"
    }
}
