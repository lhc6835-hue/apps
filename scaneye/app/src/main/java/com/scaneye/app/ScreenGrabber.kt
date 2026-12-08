package com.scaneye.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.graphics.Point
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.Image
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.os.Handler
import android.os.HandlerThread
import android.view.Display

/**
 * MediaProjection으로 폰 화면을 받아요.
 * 가장 최근 프레임 하나만 들고 있다가, 눈을 놓았을 때 그 순간의 화면을 Bitmap으로 바꿔줘요.
 */
class ScreenGrabber(private val context: Context, private val projection: MediaProjection) {

    private val thread = HandlerThread("scaneye-grab").apply { start() }
    private val handler = Handler(thread.looper)
    private val lock = Object()

    private var reader: ImageReader? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var held: Image? = null
    private var frameNo = 0L

    /** 실제 화면 크기 (px) */
    @Volatile var screenW = 0; private set
    @Volatile var screenH = 0; private set

    private fun realSize(): Point {
        val dm = context.getSystemService(DisplayManager::class.java)
        val p = Point()
        @Suppress("DEPRECATION")
        dm.getDisplay(Display.DEFAULT_DISPLAY).getRealSize(p)
        return p
    }

    /** 처음엔 가상 디스플레이를 만들고, 이후엔 화면 회전을 따라가요. */
    fun ensureSize() = synchronized(this) {
        val size = realSize()
        if (size.x == screenW && size.y == screenH && virtualDisplay != null) return@synchronized

        screenW = size.x
        screenH = size.y
        val dpi = context.resources.displayMetrics.densityDpi

        val newReader = ImageReader.newInstance(screenW, screenH, PixelFormat.RGBA_8888, 3)
        newReader.setOnImageAvailableListener({ r -> onFrame(r) }, handler)

        val old = reader
        synchronized(lock) {
            held?.close()
            held = null
            reader = newReader
        }
        val vd = virtualDisplay
        if (vd == null) {
            virtualDisplay = projection.createVirtualDisplay(
                "scaneye", screenW, screenH, dpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
                newReader.surface, null, handler
            )
        } else {
            // 안드로이드 14부터는 가상 디스플레이를 다시 만들 수 없어서 크기만 바꿔요
            vd.resize(screenW, screenH, dpi)
            vd.surface = newReader.surface
        }
        try { old?.close() } catch (_: Exception) {}
    }

    private fun onFrame(r: ImageReader) {
        synchronized(lock) {
            if (r !== reader) {
                try { r.acquireLatestImage()?.close() } catch (_: Exception) {}
                return
            }
            val img = try { r.acquireLatestImage() } catch (e: Exception) { null } ?: return
            held?.close()
            held = img
            frameNo++
            lock.notifyAll()
        }
    }

    fun frameCount(): Long = synchronized(lock) { frameNo }

    /**
     * [since] 이후에 새 프레임이 올 때까지 최대 [timeoutMs] 기다렸다가 화면을 돌려줘요.
     * (눈 아이콘을 숨긴 뒤의 깨끗한 화면을 받기 위해서예요)
     */
    fun grabAfter(since: Long, timeoutMs: Long): Bitmap? {
        synchronized(lock) {
            val deadline = System.currentTimeMillis() + timeoutMs
            while (frameNo <= since) {
                val left = deadline - System.currentTimeMillis()
                if (left <= 0) break
                lock.wait(left)
            }
            val img = held ?: return null
            return toBitmap(img)
        }
    }

    private fun toBitmap(img: Image): Bitmap {
        val plane = img.planes[0]
        val pixelStride = plane.pixelStride
        val rowStride = plane.rowStride
        val paddedW = rowStride / pixelStride
        val buffer = plane.buffer
        buffer.rewind()
        val padded = Bitmap.createBitmap(paddedW, img.height, Bitmap.Config.ARGB_8888)
        padded.copyPixelsFromBuffer(buffer)
        if (paddedW == img.width) return padded
        return Bitmap.createBitmap(padded, 0, 0, img.width, img.height).also { padded.recycle() }
    }

    fun release() {
        try { virtualDisplay?.release() } catch (_: Exception) {}
        synchronized(lock) {
            held?.close()
            held = null
            try { reader?.close() } catch (_: Exception) {}
            reader = null
        }
        virtualDisplay = null
        thread.quitSafely()
    }
}
