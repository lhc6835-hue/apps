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
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.RadioGroup
import android.widget.TextView
import android.widget.Toast

class MainActivity : Activity() {

    private lateinit var prefs: Prefs
    private lateinit var startBtn: Button
    private lateinit var statusText: TextView
    private lateinit var keyInput: EditText
    private lateinit var modelInput: EditText
    private lateinit var keyTitle: TextView
    private lateinit var keyHint: TextView

    /** 프로그램이 칸을 채우는 중엔 저장하지 않으려고 */
    private var loading = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        prefs = Prefs(this)

        startBtn = findViewById(R.id.startBtn)
        statusText = findViewById(R.id.statusText)
        keyInput = findViewById(R.id.keyInput)
        modelInput = findViewById(R.id.modelInput)
        keyTitle = findViewById(R.id.keyTitle)
        keyHint = findViewById(R.id.keyHint)

        val rg = findViewById<RadioGroup>(R.id.rgProvider)
        rg.check(
            when (prefs.provider) {
                Prefs.OPENAI -> R.id.rbOpenai
                Prefs.CLAUDE -> R.id.rbClaude
                else -> R.id.rbGemini
            }
        )
        rg.setOnCheckedChangeListener { _, id ->
            prefs.provider = when (id) {
                R.id.rbOpenai -> Prefs.OPENAI
                R.id.rbClaude -> Prefs.CLAUDE
                else -> Prefs.GEMINI
            }
            loadProviderFields()
        }

        keyInput.addTextChangedListener(watcher { if (!loading) prefs.setKey(prefs.provider, it) })
        modelInput.addTextChangedListener(watcher { if (!loading) prefs.setCustomModel(prefs.provider, it) })

        val extra = findViewById<EditText>(R.id.extraInput)
        extra.setText(prefs.extra)
        extra.addTextChangedListener(watcher { prefs.extra = it })

        findViewById<CheckBox>(R.id.showKey).setOnCheckedChangeListener { _, show ->
            keyInput.inputType = InputType.TYPE_CLASS_TEXT or
                if (show) InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD else InputType.TYPE_TEXT_VARIATION_PASSWORD
            keyInput.setSelection(keyInput.text.length)
        }

        findViewById<Button>(R.id.getKeyBtn).setOnClickListener {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(Prefs.keyUrl(prefs.provider))))
        }

        loadProviderFields()

        startBtn.setOnClickListener {
            if (ScanService.running) {
                startService(Intent(this, ScanService::class.java).setAction(ScanService.ACTION_STOP))
                startBtn.postDelayed({ refresh() }, 300)
            } else {
                beginStart()
            }
        }
    }

    private fun watcher(onChange: (String) -> Unit) = object : TextWatcher {
        override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
        override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
        override fun afterTextChanged(s: Editable?) = onChange(s?.toString().orEmpty())
    }

    private fun loadProviderFields() {
        val p = prefs.provider
        loading = true
        keyInput.setText(prefs.key(p))
        modelInput.setText(prefs.customModel(p))
        modelInput.hint = Prefs.defaultModel(p)
        loading = false
        keyTitle.text = "${Prefs.label(p)} API 키"
        keyHint.text = when (p) {
            Prefs.OPENAI -> "platform.openai.com에서 받아요. ChatGPT 유료 구독과는 따로, 쓴 만큼 요금이 나가요 (한 번에 1~2원 정도)."
            Prefs.CLAUDE -> "console.anthropic.com에서 받아요. 쓴 만큼 요금이 나가요."
            else -> "Google AI Studio에서 구글 계정으로 바로 받을 수 있어요. 무료 사용량이 있어서 처음 쓰기 좋아요."
        }
    }

    override fun onResume() {
        super.onResume()
        refresh()
    }

    private fun refresh() {
        if (ScanService.running) {
            startBtn.text = "눈 끄기"
            statusText.text = "눈이 떠 있어요. 다른 앱으로 가서 궁금한 곳에 끌어다 놓아 보세요."
        } else {
            startBtn.text = "눈 띄우기"
            statusText.text = when {
                prefs.key().isBlank() -> "먼저 아래에 ${Prefs.label(prefs.provider)} API 키를 넣어주세요"
                !Settings.canDrawOverlays(this) -> "'다른 앱 위에 표시' 권한이 필요해요"
                else -> ""
            }
        }
    }

    /** 권한을 하나씩 확인하고, 다 되면 화면 녹화 동의 창을 띄워요. */
    private fun beginStart() {
        if (prefs.key().isBlank()) {
            Toast.makeText(this, "${Prefs.label(prefs.provider)} API 키를 먼저 넣어주세요", Toast.LENGTH_LONG).show()
            keyInput.requestFocus()
            refresh()
            return
        }
        if (!Settings.canDrawOverlays(this)) {
            Toast.makeText(this, "스캔아이를 찾아 '다른 앱 위에 표시'를 켜고 돌아와 주세요", Toast.LENGTH_LONG).show()
            startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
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
            Toast.makeText(this, "화면 보기를 허락해야 쓸 수 있어요", Toast.LENGTH_SHORT).show()
            return
        }
        val svc = Intent(this, ScanService::class.java)
            .setAction(ScanService.ACTION_START)
            .putExtra(ScanService.EXTRA_CODE, resultCode)
            .putExtra(ScanService.EXTRA_DATA, data)
        startForegroundService(svc)
        Toast.makeText(this, "눈을 띄웠어요. 궁금한 곳에 끌어다 놓아 보세요", Toast.LENGTH_LONG).show()
        moveTaskToBack(true)
    }

    companion object {
        private const val REQ_CAPTURE = 1
        private const val REQ_NOTIF = 2
    }
}
