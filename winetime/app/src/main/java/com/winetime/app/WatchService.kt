package com.winetime.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager

/**
 * 화면이 켜져 있는 동안 30초마다 사용 시간을 확인해서
 * 위젯을 갱신하고, 미리 경고하고, 잔이 비면 폰을 잠근다.
 */
class WatchService : Service() {

    companion object {
        private const val CH_STATUS = "status"
        private const val CH_ALERT = "alert"
        private const val ID_ONGOING = 1
        private const val ID_ALERT = 2
        private const val TICK_MS = 30_000L
        private const val GRACE_MS = 15_000L
        private val WARN_AT = listOf(30, 10, 5, 1)

        fun start(ctx: Context) {
            try {
                ctx.startForegroundService(Intent(ctx, WatchService::class.java))
            } catch (e: Exception) {
                // 백그라운드에서 시작이 막힌 경우: 다음 기회(앱 열기, 재부팅)에 다시 시작된다
            }
        }
    }

    private val handler = Handler(Looper.getMainLooper())
    private lateinit var prefs: Prefs
    private var lockPending = false

    private val tick = object : Runnable {
        override fun run() {
            check()
            handler.removeCallbacks(this)
            if (isInteractive()) handler.postDelayed(this, TICK_MS)
        }
    }

    private val lockRunnable = Runnable {
        lockPending = false
        val s = WineState.compute(this)
        if (!s.isEmpty || !prefs.lockEnabled || !isInteractive()) return@Runnable
        if (PinGate.isActive()) {
            scheduleLock()          // 부모님이 PIN 입력 중이면 잠깐 기다린다
        } else {
            AdminReceiver.lockNow(this)
        }
    }

    private val screenReceiver = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) {
            when (i.action) {
                Intent.ACTION_SCREEN_OFF -> {
                    handler.removeCallbacks(tick)
                    handler.removeCallbacks(lockRunnable)
                    lockPending = false
                    check()
                }
                else -> {
                    handler.removeCallbacks(tick)
                    handler.post(tick)
                }
            }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        prefs = Prefs(this)
        createChannels()
        val n = ongoing(WineState.compute(this))
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(ID_ONGOING, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(ID_ONGOING, n)
        }
        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_ON)
            addAction(Intent.ACTION_SCREEN_OFF)
            addAction(Intent.ACTION_USER_PRESENT)
        }
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(screenReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            registerReceiver(screenReceiver, filter)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        handler.removeCallbacks(tick)
        handler.post(tick)
        return START_STICKY
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        try { unregisterReceiver(screenReceiver) } catch (_: Exception) {}
        super.onDestroy()
    }

    private fun isInteractive(): Boolean = getSystemService(PowerManager::class.java)?.isInteractive == true

    private fun check() {
        val s = WineState.compute(this)
        WidgetUpdater.update(this, s)
        nm().notify(ID_ONGOING, ongoing(s))
        if (!s.hasPermission) return

        // 미리 경고 (30분, 10분, 5분, 1분 남았을 때)
        if (!s.isEmpty) {
            val due = WARN_AT.filter { s.remainingMs <= it * 60_000L && s.limitMs > it * 60_000L }
            val fresh = due.filterNot { prefs.wasWarned(it) }
            if (fresh.isNotEmpty()) {
                prefs.markWarned(due)
                alert(
                    "와인이 ${TimeText.minutes(s.remainingMinutes)} 남았어요",
                    "오늘 ${TimeText.minutes(s.usedMs / 60_000)} 썼어요. 슬슬 마무리해 볼까요?",
                )
            }
            return
        }

        // 잔이 비었을 때
        val canLock = prefs.lockEnabled && AdminReceiver.isActive(this)
        if (canLock && isInteractive()) {
            if (!lockPending) {
                prefs.markWarned(listOf(0))
                alert("와인을 다 마셨어요 🍷", lockMessage())
                scheduleLock()
            }
        } else if (!prefs.wasWarned(0)) {
            prefs.markWarned(listOf(0))
            alert("와인을 다 마셨어요 🍷", lockMessage())
        }
    }

    private fun lockMessage(): String =
        if (prefs.lockEnabled && AdminReceiver.isActive(this)) "15초 뒤 폰이 잠겨요. 부모님은 눌러서 PIN을 입력하세요."
        else "오늘 정한 시간을 다 썼어요."

    private fun scheduleLock() {
        lockPending = true
        handler.removeCallbacks(lockRunnable)
        handler.postDelayed(lockRunnable, GRACE_MS)
    }

    // ---------- 알림 ----------

    private fun nm() = getSystemService(NotificationManager::class.java)

    private fun createChannels() {
        nm().createNotificationChannel(
            NotificationChannel(CH_STATUS, "남은 시간", NotificationManager.IMPORTANCE_LOW).apply {
                setShowBadge(false)
            }
        )
        nm().createNotificationChannel(
            NotificationChannel(CH_ALERT, "시간 경고", NotificationManager.IMPORTANCE_HIGH)
        )
    }

    private fun openApp(parent: Boolean): PendingIntent = PendingIntent.getActivity(
        this, if (parent) 1 else 0,
        Intent(this, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    private fun ongoing(s: WineState): Notification {
        val text = if (!s.hasPermission) "앱을 열어 권한을 허용해 주세요"
        else if (s.isEmpty) "오늘 와인을 다 마셨어요"
        else "${TimeText.minutes(s.remainingMinutes)} 남았어요 (${TimeText.minutes(s.limitMs / 60_000)} 중)"
        return Notification.Builder(this, CH_STATUS)
            .setSmallIcon(R.drawable.ic_stat_wine)
            .setContentTitle("와인타임")
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openApp(false))
            .build()
    }

    private fun alert(title: String, text: String) {
        val n = Notification.Builder(this, CH_ALERT)
            .setSmallIcon(R.drawable.ic_stat_wine)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setAutoCancel(true)
            .setContentIntent(openApp(true))
            .build()
        nm().notify(ID_ALERT, n)
    }
}

/** 와인타임 화면(PIN 입력/부모님 설정)을 보고 있는 동안(최대 5분)은 잠금을 미룬다. */
object PinGate {
    @Volatile private var since = 0L
    fun open() { since = System.currentTimeMillis() }
    fun close() { since = 0L }
    fun isActive(): Boolean = since > 0 && System.currentTimeMillis() - since < 5 * 60_000L
}
