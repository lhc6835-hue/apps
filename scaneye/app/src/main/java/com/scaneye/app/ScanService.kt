package com.scaneye.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.PixelFormat
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import android.view.View
import android.view.WindowManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * 화면을 계속 캡처 → 분석 → 오버레이에 그리는 포그라운드 서비스.
 * 알림에서 일시정지 / 끄기를 할 수 있어요.
 */
class ScanService : Service() {

    private val main = Handler(Looper.getMainLooper())
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private var loop: Job? = null

    private var projection: MediaProjection? = null
    private var grabber: ScreenGrabber? = null
    private var analyzer: Analyzer? = null
    private var overlay: OverlayView? = null
    private lateinit var prefs: Prefs

    @Volatile private var paused = false

    private val projectionCallback = object : MediaProjection.Callback() {
        override fun onStop() {
            // 사용자가 시스템에서 화면 공유를 멈춘 경우
            main.post { shutdown() }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        prefs = Prefs(this)
        createChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START -> start(intent)
            ACTION_TOGGLE -> togglePause()
            ACTION_STOP -> shutdown()
            else -> if (projection == null) stopSelf()
        }
        return START_NOT_STICKY
    }

    private fun start(intent: Intent) {
        // 안드로이드 14: getMediaProjection 전에 반드시 포그라운드가 돼 있어야 해요
        goForeground()
        if (projection != null) return

        val code = intent.getIntExtra(EXTRA_CODE, 0)
        @Suppress("DEPRECATION")
        val data: Intent? = if (Build.VERSION.SDK_INT >= 33) {
            intent.getParcelableExtra(EXTRA_DATA, Intent::class.java)
        } else {
            intent.getParcelableExtra(EXTRA_DATA)
        }
        if (data == null) { shutdown(); return }

        val mpm = getSystemService(MediaProjectionManager::class.java)
        val mp = try { mpm.getMediaProjection(code, data) } catch (e: Exception) { null }
        if (mp == null) { shutdown(); return }
        mp.registerCallback(projectionCallback, main)
        projection = mp

        grabber = ScreenGrabber(this, mp)
        analyzer = Analyzer().also { it.warmUp() }
        addOverlay()
        running = true
        paused = false
        startLoop()
    }

    private fun addOverlay() {
        val view = OverlayView(this)
        val lp = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT
        )
        lp.layoutInDisplayCutoutMode = if (Build.VERSION.SDK_INT >= 30) {
            WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
        } else {
            WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
        if (Build.VERSION.SDK_INT >= 31) {
            // 안드로이드 12+: 터치 통과 창은 일정 투명도 이하여야 터치가 아래로 전달돼요
            lp.alpha = 0.8f
        }
        getSystemService(WindowManager::class.java).addView(view, lp)
        overlay = view
    }

    private fun startLoop() {
        loop?.cancel()
        loop = scope.launch {
            while (isActive) {
                if (paused) { delay(300); continue }
                val g = grabber ?: break
                val a = analyzer ?: break
                val ov = overlay ?: break
                try {
                    // 번역이 원문을 가리고 있으면 잠깐 숨기고 찍어요 (안 그러면 자기 번역을 다시 읽어요)
                    val hide = withContext(Dispatchers.Main) {
                        val h = ov.coversContent
                        if (h) ov.visibility = View.INVISIBLE
                        h
                    }
                    if (hide) delay(HIDE_MS)
                    val bmp = g.grab()
                    if (hide) withContext(Dispatchers.Main) { ov.visibility = View.VISIBLE }

                    if (bmp != null) {
                        val result = a.analyze(bmp, prefs)
                        val sx = g.screenW.toFloat() / bmp.width
                        val sy = g.screenH.toFloat() / bmp.height
                        withContext(Dispatchers.Main) {
                            if (!paused) ov.show(result, sx, sy)
                        }
                    }
                } catch (e: Exception) {
                    Log.w(TAG, "frame failed", e)
                    withContext(Dispatchers.Main) { ov.visibility = View.VISIBLE }
                }
                delay(prefs.intervalMs)
            }
        }
    }

    private fun togglePause() {
        if (projection == null) return
        paused = !paused
        overlay?.let {
            if (paused) it.clear()
            it.visibility = if (paused) View.INVISIBLE else View.VISIBLE
        }
        getSystemService(NotificationManager::class.java).notify(NOTIF_ID, buildNotification())
    }

    private fun shutdown() {
        running = false
        loop?.cancel()
        loop = null
        overlay?.let {
            try { getSystemService(WindowManager::class.java).removeView(it) } catch (_: Exception) {}
        }
        overlay = null
        grabber?.release()
        grabber = null
        projection?.let {
            try { it.unregisterCallback(projectionCallback) } catch (_: Exception) {}
            try { it.stop() } catch (_: Exception) {}
        }
        projection = null
        val a = analyzer
        analyzer = null
        // 루프가 완전히 멈춘 뒤에 모델을 닫아요
        main.postDelayed({ a?.close() }, 2000)
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        if (running) shutdown()
        scope.cancel()
        super.onDestroy()
    }

    // ---- 알림 ----

    private fun goForeground() {
        val n = buildNotification()
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
        } else {
            startForeground(NOTIF_ID, n)
        }
    }

    private fun createChannel() {
        val ch = NotificationChannel(CHANNEL, "스캔 중 표시", NotificationManager.IMPORTANCE_LOW)
        ch.setShowBadge(false)
        getSystemService(NotificationManager::class.java).createNotificationChannel(ch)
    }

    private fun buildNotification(): Notification {
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java), flags
        )
        val toggle = PendingIntent.getService(
            this, 1, Intent(this, ScanService::class.java).setAction(ACTION_TOGGLE), flags
        )
        val stop = PendingIntent.getService(
            this, 2, Intent(this, ScanService::class.java).setAction(ACTION_STOP), flags
        )
        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_scan)
            .setContentTitle(if (paused) "스캔 일시정지" else "화면 스캔 중")
            .setContentText(if (paused) "다시 시작을 누르면 이어서 봐요" else "물체와 외국어를 찾고 있어요")
            .setContentIntent(open)
            .setOngoing(true)
            .addAction(Notification.Action.Builder(null, if (paused) "다시 시작" else "일시정지", toggle).build())
            .addAction(Notification.Action.Builder(null, "끄기", stop).build())
            .build()
    }

    companion object {
        private const val TAG = "ScanEye"
        const val ACTION_START = "com.scaneye.app.START"
        const val ACTION_TOGGLE = "com.scaneye.app.TOGGLE"
        const val ACTION_STOP = "com.scaneye.app.STOP"
        const val EXTRA_CODE = "code"
        const val EXTRA_DATA = "data"

        private const val CHANNEL = "scan"
        private const val NOTIF_ID = 7
        private const val HIDE_MS = 90L

        @Volatile var running = false
    }
}
