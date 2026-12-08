package com.scaneye.app

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RectF
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * 화면에 눈 아이콘을 띄워두고, 눈을 끌어다 놓은 곳을 찍어서 AI에게 물어봐요.
 * 결과는 초록 박스 + 설명 카드로 보여줘요.
 */
class ScanService : Service() {

    private val main = Handler(Looper.getMainLooper())
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var job: Job? = null

    private lateinit var wm: WindowManager
    private lateinit var prefs: Prefs

    private var projection: MediaProjection? = null
    private var grabber: ScreenGrabber? = null

    private var bubble: EyeBubbleView? = null
    private lateinit var bubbleLp: WindowManager.LayoutParams
    private var boxView: BoxOverlayView? = null
    private var card: ResultCard? = null
    private var cardLp: WindowManager.LayoutParams? = null

    private val d get() = resources.displayMetrics.density
    private fun dp(v: Float) = (v * d).roundToInt()

    private val projectionCallback = object : MediaProjection.Callback() {
        override fun onStop() {
            main.post { shutdown() }
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        prefs = Prefs(this)
        wm = getSystemService(WindowManager::class.java)
        createChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START -> start(intent)
            ACTION_STOP -> shutdown()
            else -> if (projection == null) stopSelf()
        }
        return START_NOT_STICKY
    }

    private fun start(intent: Intent) {
        // 안드로이드 14: getMediaProjection 전에 반드시 포그라운드여야 해요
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

        grabber = ScreenGrabber(this, mp).also { it.ensureSize() }
        addBoxOverlay()
        addBubble()
        running = true
    }

    // ---------------- 창들 ----------------

    private fun overlayType() = WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY

    private fun applyCutout(lp: WindowManager.LayoutParams) {
        lp.layoutInDisplayCutoutMode = if (Build.VERSION.SDK_INT >= 30) {
            WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
        } else {
            WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
    }

    private fun addBoxOverlay() {
        val v = BoxOverlayView(this)
        val lp = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            overlayType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT
        )
        applyCutout(lp)
        // 안드로이드 12+: 화면 전체를 덮는 통과 창은 투명도 0.8 이하여야 아래 앱이 터치돼요
        if (Build.VERSION.SDK_INT >= 31) lp.alpha = 0.8f
        wm.addView(v, lp)
        boxView = v
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun addBubble() {
        val size = dp(BUBBLE_DP)
        val v = EyeBubbleView(this)
        val lp = WindowManager.LayoutParams(
            size, size, overlayType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT
        )
        applyCutout(lp)
        lp.gravity = Gravity.TOP or Gravity.START
        val g = grabber
        val sw = g?.screenW ?: resources.displayMetrics.widthPixels
        val sh = g?.screenH ?: resources.displayMetrics.heightPixels
        lp.x = prefs.bubbleX.takeIf { it >= 0 } ?: (sw - size - dp(12f))
        lp.y = prefs.bubbleY.takeIf { it >= 0 } ?: (sh * 0.45f).toInt()
        clampBubble(lp)

        val slop = ViewConfiguration.get(this).scaledTouchSlop
        var downX = 0f
        var downY = 0f
        var startX = 0
        var startY = 0
        var dragging = false

        v.setOnTouchListener { _, e ->
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    downX = e.rawX; downY = e.rawY
                    startX = lp.x; startY = lp.y
                    dragging = false
                    true
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = e.rawX - downX
                    val dy = e.rawY - downY
                    if (!dragging && (abs(dx) > slop || abs(dy) > slop)) {
                        dragging = true
                        v.lifted = true
                        dismissResult()
                    }
                    if (dragging) {
                        lp.x = startX + dx.toInt()
                        lp.y = startY + dy.toInt()
                        clampBubble(lp)
                        try { wm.updateViewLayout(v, lp) } catch (_: Exception) {}
                    }
                    true
                }
                MotionEvent.ACTION_UP -> {
                    v.lifted = false
                    prefs.bubbleX = lp.x
                    prefs.bubbleY = lp.y
                    if (dragging) {
                        scanUnderBubble()
                    } else if (card != null) {
                        // 결과가 떠 있을 때 눈을 톡 치면 닫혀요
                        dismissResult()
                    } else {
                        // 그냥 톡 치면 지금 자리를 다시 봐요
                        scanUnderBubble()
                    }
                    true
                }
                MotionEvent.ACTION_CANCEL -> {
                    v.lifted = false
                    true
                }
                else -> false
            }
        }

        wm.addView(v, lp)
        bubble = v
        bubbleLp = lp
    }

    private fun clampBubble(lp: WindowManager.LayoutParams) {
        val g = grabber
        val sw = g?.screenW ?: resources.displayMetrics.widthPixels
        val sh = g?.screenH ?: resources.displayMetrics.heightPixels
        val size = dp(BUBBLE_DP)
        // 눈의 가운데가 화면 끝까지 닿을 수 있게 반쯤은 밖으로 나가도 돼요
        lp.x = lp.x.coerceIn(-size / 2, sw - size / 2)
        lp.y = lp.y.coerceIn(-size / 2, sh - size / 2)
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        // 화면이 돌아가면 크기를 다시 맞추고, 결과는 위치가 안 맞으니 닫아요
        grabber?.ensureSize()
        dismissResult()
        val b = bubble ?: return
        clampBubble(bubbleLp)
        try { wm.updateViewLayout(b, bubbleLp) } catch (_: Exception) {}
    }

    private fun dismissResult() {
        job?.cancel()
        job = null
        bubble?.busy = false
        boxView?.show(null)
        card?.let { try { wm.removeView(it) } catch (_: Exception) {} }
        card = null
        cardLp = null
    }

    // ---------------- 스캔 ----------------

    private fun scanUnderBubble() {
        val b = bubble ?: return
        val g = grabber ?: return
        val loc = IntArray(2)
        b.getLocationOnScreen(loc)
        val tx = loc[0] + b.width / 2f
        val ty = loc[1] + b.height / 2f

        dismissResult()
        b.busy = true

        job = scope.launch {
            val t0 = SystemClock.elapsedRealtime()
            try {
                // 눈을 잠깐 숨기고 깨끗한 화면을 찍어요
                b.visibility = View.INVISIBLE
                delay(120)
                val since = g.frameCount()
                val shot = withContext(Dispatchers.IO) { g.grabAfter(since, 150) }
                b.visibility = View.VISIBLE
                if (shot == null) {
                    showError(tx, ty, "화면을 가져오지 못했어요. 다시 해보세요.")
                    return@launch
                }

                showLoading(tx, ty)

                val (full, zoom) = withContext(Dispatchers.Default) {
                    val px = tx * shot.width / g.screenW
                    val py = ty * shot.height / g.screenH
                    makeFullImage(shot, px, py) to makeZoom(shot, px, py)
                }
                shot.recycle()

                val answer = AiClient.ask(prefs, full, zoom)
                full.recycle(); zoom.recycle()

                val secs = (SystemClock.elapsedRealtime() - t0) / 100 / 10f
                val screenBox = answer.box?.let {
                    RectF(it.left * g.screenW, it.top * g.screenH, it.right * g.screenW, it.bottom * g.screenH)
                }
                boxView?.show(screenBox ?: RectF(tx - dp(30f), ty - dp(30f), tx + dp(30f), ty + dp(30f)))
                val c = ensureCard()
                c.showAnswer(answer, "${Prefs.label(prefs.provider)} · ${prefs.model()} · ${secs}초")
                placeCard(screenBox?.top ?: (ty - dp(36f)), screenBox?.bottom ?: (ty + dp(36f)))
            } catch (e: AiException) {
                showError(tx, ty, e.message ?: "알 수 없는 오류예요.")
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (e: Exception) {
                Log.w(TAG, "scan failed", e)
                showError(tx, ty, "문제가 생겼어요: ${e.message}")
            } finally {
                b.visibility = View.VISIBLE
                b.busy = false
            }
        }
    }

    private fun showLoading(tx: Float, ty: Float) {
        val c = ensureCard()
        c.showLoading(Prefs.label(prefs.provider))
        placeCard(ty - dp(36f), ty + dp(36f))
    }

    private fun showError(tx: Float, ty: Float, msg: String) {
        val c = ensureCard()
        c.showError(msg)
        placeCard(ty - dp(36f), ty + dp(36f))
    }

    private fun ensureCard(): ResultCard {
        card?.let { return it }
        val c = ResultCard(this) { dismissResult() }
        val lp = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or
                WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT
        )
        applyCutout(lp)
        lp.gravity = Gravity.TOP or Gravity.START
        lp.horizontalMargin = 0f
        wm.addView(c, lp)
        card = c
        cardLp = lp
        // 눈이 카드 위에 오도록 다시 올려요
        bubble?.let { b ->
            try { wm.removeView(b); wm.addView(b, bubbleLp) } catch (_: Exception) {}
        }
        return c
    }

    /** 대상 위나 아래 중 넓은 쪽에 카드를 놓아요 */
    private fun placeCard(anchorTop: Float, anchorBottom: Float) {
        val c = card ?: return
        val lp = cardLp ?: return
        val g = grabber ?: return
        val sw = g.screenW
        val sh = g.screenH
        val margin = dp(12f)
        val gap = dp(10f)
        val chrome = dp(90f) // 제목·여백

        lp.width = sw - margin * 2
        lp.x = margin
        val spaceBelow = sh - anchorBottom - gap - dp(24f)
        val spaceAbove = anchorTop - gap - dp(40f)
        val useBelow = spaceBelow >= spaceAbove
        val space = max(if (useBelow) spaceBelow else spaceAbove, dp(160f).toFloat())
        val maxBody = min(space - chrome, sh * 0.45f).toInt().coerceAtLeast(dp(80f))
        c.setMaxBodyHeight(maxBody)

        if (useBelow) {
            lp.gravity = Gravity.TOP or Gravity.START
            lp.y = min(anchorBottom + gap, sh - dp(160f).toFloat()).toInt()
        } else {
            lp.gravity = Gravity.BOTTOM or Gravity.START
            lp.y = min(sh - anchorTop + gap, sh - dp(160f).toFloat()).toInt()
        }
        try { wm.updateViewLayout(c, lp) } catch (_: Exception) {}
    }

    /** 전체 화면을 줄이고, 가리킨 곳에 빨간 조준점을 그려요 */
    private fun makeFullImage(src: Bitmap, px: Float, py: Float): Bitmap {
        val scale = min(1f, FULL_MAX / max(src.width, src.height).toFloat())
        val w = (src.width * scale).toInt()
        val h = (src.height * scale).toInt()
        val out = Bitmap.createScaledBitmap(src, w, h, true).copy(Bitmap.Config.ARGB_8888, true)
        val c = Canvas(out)
        val x = px * scale
        val y = py * scale
        val r = min(w, h) * 0.05f
        val outline = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE; color = Color.WHITE; strokeWidth = max(5f, r * 0.22f)
        }
        val red = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE; color = Color.parseColor("#FF1744"); strokeWidth = max(3f, r * 0.12f)
        }
        for (p in listOf(outline, red)) {
            c.drawCircle(x, y, r, p)
            c.drawLine(x - r * 1.5f, y, x - r * 0.5f, y, p)
            c.drawLine(x + r * 0.5f, y, x + r * 1.5f, y, p)
            c.drawLine(x, y - r * 1.5f, x, y - r * 0.5f, p)
            c.drawLine(x, y + r * 0.5f, x, y + r * 1.5f, p)
        }
        return out
    }

    /** 가리킨 곳 주변을 확대해서 잘라요 (가운데 = 가리킨 곳) */
    private fun makeZoom(src: Bitmap, px: Float, py: Float): Bitmap {
        val side = (min(src.width, src.height) * 0.55f).toInt().coerceAtLeast(64)
        val left = (px - side / 2f).toInt().coerceIn(0, max(0, src.width - side))
        val top = (py - side / 2f).toInt().coerceIn(0, max(0, src.height - side))
        val w = min(side, src.width - left)
        val h = min(side, src.height - top)
        val crop = Bitmap.createBitmap(src, left, top, w, h)
        if (max(w, h) <= ZOOM_MAX) return crop
        val s = ZOOM_MAX / max(w, h).toFloat()
        return Bitmap.createScaledBitmap(crop, (w * s).toInt(), (h * s).toInt(), true).also { crop.recycle() }
    }

    // ---------------- 정리 ----------------

    private fun shutdown() {
        running = false
        job?.cancel()
        dismissResult()
        bubble?.let { try { wm.removeView(it) } catch (_: Exception) {} }
        bubble = null
        boxView?.let { try { wm.removeView(it) } catch (_: Exception) {} }
        boxView = null
        grabber?.release()
        grabber = null
        projection?.let {
            try { it.unregisterCallback(projectionCallback) } catch (_: Exception) {}
            try { it.stop() } catch (_: Exception) {}
        }
        projection = null
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        if (running) shutdown()
        scope.cancel()
        super.onDestroy()
    }

    // ---------------- 알림 ----------------

    private fun goForeground() {
        val n = buildNotification()
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
        } else {
            startForeground(NOTIF_ID, n)
        }
    }

    private fun createChannel() {
        val ch = NotificationChannel(CHANNEL, "스캔아이 켜짐 표시", NotificationManager.IMPORTANCE_LOW)
        ch.setShowBadge(false)
        getSystemService(NotificationManager::class.java).createNotificationChannel(ch)
    }

    private fun buildNotification(): Notification {
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), flags)
        val stop = PendingIntent.getService(
            this, 2, Intent(this, ScanService::class.java).setAction(ACTION_STOP), flags
        )
        return Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_stat_scan)
            .setContentTitle("스캔아이 켜짐")
            .setContentText("눈 아이콘을 궁금한 곳에 끌어다 놓으세요")
            .setContentIntent(open)
            .setOngoing(true)
            .addAction(Notification.Action.Builder(null, "끄기", stop).build())
            .build()
    }

    companion object {
        private const val TAG = "ScanEye"
        const val ACTION_START = "com.scaneye.app.START"
        const val ACTION_STOP = "com.scaneye.app.STOP"
        const val EXTRA_CODE = "code"
        const val EXTRA_DATA = "data"

        private const val CHANNEL = "scan"
        private const val NOTIF_ID = 7
        private const val BUBBLE_DP = 64f
        private const val FULL_MAX = 1280f
        private const val ZOOM_MAX = 1024f

        @Volatile var running = false
    }
}
