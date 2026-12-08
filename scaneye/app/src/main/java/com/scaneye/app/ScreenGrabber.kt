package com.scaneye.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.graphics.Point
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.os.Handler
import android.os.HandlerThread
import android.view.Display

/**
 * MediaProjection으로 폰 화면을 받아서 Bitmap으로 넘겨줘요.
 * 분석 속도를 위해 긴 쪽이 [MAX_SIDE]px가 되도록 줄여서 받아요.
 * 화면이 돌아가면(가로/세로) 크기를 다시 맞춰요.
 */
class ScreenGrabber(private val context: Context, private val projection: MediaProjection) {

    private val thread = HandlerThread("scaneye-grab").apply { start() }
    private val handler = Handler(thread.looper)

    private var reader: ImageReader? = null
    private var virtualDisplay: VirtualDisplay? = null

    /** 실제 화면 크기 (px) */
    var screenW = 0; private set
    var screenH = 0; private set

    /** 캡처 크기 (px) */
    var capW = 0; private set
    var capH = 0; private set

    private var lastBitmap: Bitmap? = null

    private fun realSize(): Point {
        val dm = context.getSystemService(DisplayManager::class.java)
        val p = Point()
        @Suppress("DEPRECATION")
        dm.getDisplay(Display.DEFAULT_DISPLAY).getRealSize(p)
        return p
    }

    /** 처음 호출 때 가상 디스플레이를 만들고, 이후엔 화면 회전을 따라가요. */
    @Synchronized
    private fun ensureSize() {
        val size = realSize()
        if (size.x == screenW && size.y == screenH && virtualDisplay != null) return

        screenW = size.x
        screenH = size.y
        val scale = minOf(1f, MAX_SIDE / maxOf(screenW, screenH).toFloat())
        capW = maxOf(1, (screenW * scale).toInt())
        capH = maxOf(1, (screenH * scale).toInt())
        val dpi = context.resources.displayMetrics.densityDpi

        val newReader = ImageReader.newInstance(capW, capH, PixelFormat.RGBA_8888, 2)
        val vd = virtualDisplay
        if (vd == null) {
            virtualDisplay = projection.createVirtualDisplay(
                "scaneye", capW, capH, dpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                newReader.surface, null, handler
            )
        } else {
            // 안드로이드 14부터는 가상 디스플레이를 다시 만들 수 없어서 크기만 바꿔요
            vd.resize(capW, capH, dpi)
            vd.surface = newReader.surface
        }
        reader?.close()
        reader = newReader
        lastBitmap = null
    }

    /**
     * 지금 화면을 한 장 가져와요. 화면이 그대로라 새 프레임이 없으면 마지막 장면을 돌려줘요.
     * 돌려받은 Bitmap은 다음 grab 전까지만 쓰세요.
     */
    fun grab(): Bitmap? {
        ensureSize()
        val r = reader ?: return lastBitmap
        val image = try {
            r.acquireLatestImage()
        } catch (e: IllegalStateException) {
            null
        } ?: return lastBitmap

        image.use { img ->
            val plane = img.planes[0]
            val pixelStride = plane.pixelStride
            val rowStride = plane.rowStride
            val paddedW = rowStride / pixelStride
            val padded = Bitmap.createBitmap(paddedW, img.height, Bitmap.Config.ARGB_8888)
            padded.copyPixelsFromBuffer(plane.buffer)
            val bmp = if (paddedW == img.width) {
                padded
            } else {
                Bitmap.createBitmap(padded, 0, 0, img.width, img.height).also { padded.recycle() }
            }
            lastBitmap = bmp
            return bmp
        }
    }

    fun release() {
        try { virtualDisplay?.release() } catch (_: Exception) {}
        try { reader?.close() } catch (_: Exception) {}
        virtualDisplay = null
        reader = null
        thread.quitSafely()
    }

    companion object {
        private const val MAX_SIDE = 1280f
    }
}
