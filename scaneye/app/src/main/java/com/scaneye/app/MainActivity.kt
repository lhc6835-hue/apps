package com.scaneye.app

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.media.projection.MediaProjectionConfig
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.widget.Button
import android.widget.RadioGroup
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast

class MainActivity : Activity() {

    private lateinit var prefs: Prefs
    private lateinit var startBtn: Button
    private lateinit var statusText: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        prefs = Prefs(this)

        startBtn = findViewById(R.id.startBtn)
        statusText = findViewById(R.id.statusText)

        bindSwitch(R.id.swObjects, prefs.objects) { prefs.objects = it }
        bindSwitch(R.id.swScene, prefs.scene) { prefs.scene = it }
        bindSwitch(R.id.swTranslate, prefs.translate) { prefs.translate = it }

        val rgScript = findViewById<RadioGroup>(R.id.rgScript)
        rgScript.check(
            when (prefs.script) {
                Prefs.SCRIPT_JA -> R.id.rbJapanese
                Prefs.SCRIPT_ZH -> R.id.rbChinese
                else -> R.id.rbLatin
            }
        )
        rgScript.setOnCheckedChangeListener { _, id ->
            prefs.script = when (id) {
                R.id.rbJapanese -> Prefs.SCRIPT_JA
                R.id.rbChinese -> Prefs.SCRIPT_ZH
                else -> Prefs.SCRIPT_LATIN
            }
        }

        val rgSpeed = findViewById<RadioGroup>(R.id.rgSpeed)
        rgSpeed.check(
            when (prefs.intervalMs) {
                Prefs.INTERVAL_FAST -> R.id.rbFast
                Prefs.INTERVAL_SLOW -> R.id.rbSlow
                else -> R.id.rbNormal
            }
        )
        rgSpeed.setOnCheckedChangeListener { _, id ->
            prefs.intervalMs = when (id) {
                R.id.rbFast -> Prefs.INTERVAL_FAST
                R.id.rbSlow -> Prefs.INTERVAL_SLOW
                else -> Prefs.INTERVAL_NORMAL
            }
        }

        startBtn.setOnClickListener {
            if (ScanService.running) {
                startService(Intent(this, ScanService::class.java).setAction(ScanService.ACTION_STOP))
                startBtn.postDelayed({ refresh() }, 300)
            } else {
                beginStart()
            }
        }
    }

    override fun onResume() {
        super.onResume()
        refresh()
    }

    private fun bindSwitch(id: Int, initial: Boolean, onChange: (Boolean) -> Unit) {
        val sw = findViewById<Switch>(id)
        sw.isChecked = initial
        sw.setOnCheckedChangeListener { _, checked -> onChange(checked) }
    }

    private fun refresh() {
        if (ScanService.running) {
            startBtn.text = "스캔 끄기"
            statusText.text = "스캔 중이에요. 다른 앱으로 가서 확인해 보세요."
        } else {
            startBtn.text = "스캔 시작"
            statusText.text = if (Settings.canDrawOverlays(this)) "" else "'다른 앱 위에 표시' 권한이 필요해요"
        }
    }

    /** 권한을 하나씩 확인하고, 다 되면 화면 녹화 동의 창을 띄워요. */
    private fun beginStart() {
        if (!Settings.canDrawOverlays(this)) {
            Toast.makeText(this, "스캔아이를 찾아 '다른 앱 위에 표시'를 켜고 돌아와 주세요", Toast.LENGTH_LONG).show()
            startActivity(
                Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName"))
            )
            return
        }
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), REQ_NOTIF)
            return
        }
        askCapture()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        // 알림 권한을 거절해도 스캔은 돼요 (끄기 버튼이 알림에 있어서 권장만 해요)
        if (requestCode == REQ_NOTIF) askCapture()
    }

    private fun askCapture() {
        val mpm = getSystemService(MediaProjectionManager::class.java)
        val intent = if (Build.VERSION.SDK_INT >= 34) {
            // 앱 하나가 아니라 전체 화면을 보도록 고정
            mpm.createScreenCaptureIntent(MediaProjectionConfig.createConfigForDefaultDisplay())
        } else {
            mpm.createScreenCaptureIntent()
        }
        @Suppress("DEPRECATION")
        startActivityForResult(intent, REQ_CAPTURE)
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != REQ_CAPTURE) return
        if (resultCode != RESULT_OK || data == null) {
            Toast.makeText(this, "화면 보기를 허락해야 스캔할 수 있어요", Toast.LENGTH_SHORT).show()
            return
        }
        val svc = Intent(this, ScanService::class.java)
            .setAction(ScanService.ACTION_START)
            .putExtra(ScanService.EXTRA_CODE, resultCode)
            .putExtra(ScanService.EXTRA_DATA, data)
        startForegroundService(svc)
        Toast.makeText(this, "스캔을 시작했어요", Toast.LENGTH_SHORT).show()
        // 바로 홈으로 나가서 다른 앱 위에서 볼 수 있게
        moveTaskToBack(true)
    }

    companion object {
        private const val REQ_CAPTURE = 1
        private const val REQ_NOTIF = 2
    }
}
