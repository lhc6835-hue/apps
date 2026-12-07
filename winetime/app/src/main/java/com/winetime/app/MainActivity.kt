package com.winetime.app

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.app.admin.DevicePolicyManager
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.text.InputType
import android.view.View
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.NumberPicker
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast

class MainActivity : Activity() {

    private lateinit var prefs: Prefs
    private var unlocked = false

    private val minuteSteps = (0..55 step 5).toList()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        prefs = Prefs(this)

        val hours = findViewById<NumberPicker>(R.id.pickHours).apply {
            minValue = 0; maxValue = 12
        }
        val mins = findViewById<NumberPicker>(R.id.pickMinutes).apply {
            minValue = 0; maxValue = minuteSteps.size - 1
            displayedValues = minuteSteps.map { "%02d".format(it) }.toTypedArray()
        }
        hours.value = prefs.limitMinutes / 60
        mins.value = (prefs.limitMinutes % 60) / 5

        findViewById<Button>(R.id.btnSaveLimit).setOnClickListener {
            val total = hours.value * 60 + minuteSteps[mins.value]
            if (total < 5) {
                toast("최소 5분 이상으로 정해 주세요")
                return@setOnClickListener
            }
            prefs.limitMinutes = total
            toast("하루 ${TimeText.minutes(total.toLong())}으로 정했어요")
            refreshAll()
        }

        findViewById<Button>(R.id.btnBonus15).setOnClickListener { addBonus(15) }
        findViewById<Button>(R.id.btnBonus30).setOnClickListener { addBonus(30) }
        findViewById<Button>(R.id.btnBonusReset).setOnClickListener {
            prefs.bonusMinutesToday = 0
            toast("오늘 추가 시간을 취소했어요")
            refreshAll()
        }

        findViewById<Switch>(R.id.switchLock).apply {
            isChecked = prefs.lockEnabled
            setOnCheckedChangeListener { _, on -> prefs.lockEnabled = on; refreshAll() }
        }

        findViewById<Button>(R.id.btnUsage).setOnClickListener { openUsageSettings() }
        findViewById<Button>(R.id.btnAdmin).setOnClickListener {
            startActivity(
                Intent(DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN)
                    .putExtra(DevicePolicyManager.EXTRA_DEVICE_ADMIN, AdminReceiver.component(this))
                    .putExtra(DevicePolicyManager.EXTRA_ADD_EXPLANATION, getString(R.string.admin_desc))
            )
        }
        findViewById<Button>(R.id.btnNotif).setOnClickListener {
            if (Build.VERSION.SDK_INT >= 33) {
                requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
            }
        }
        findViewById<Button>(R.id.btnBattery).setOnClickListener {
            try {
                startActivity(
                    Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName"))
                )
            } catch (e: Exception) {
                startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            }
        }
        findViewById<Button>(R.id.btnPin).setOnClickListener { showSetPinDialog() }
        findViewById<Button>(R.id.btnAddWidget).setOnClickListener { pinWidget() }

        findViewById<Button>(R.id.btnPinOk).setOnClickListener { tryUnlock() }
        findViewById<EditText>(R.id.pinInput).setOnEditorActionListener { _, _, _ -> tryUnlock(); true }
    }

    override fun onResume() {
        super.onResume()
        WatchService.start(this)
        showPinOverlayIfNeeded()
        refreshAll()
    }

    override fun onPause() {
        super.onPause()
        PinGate.close()
    }

    override fun onStop() {
        super.onStop()
        unlocked = false   // 앱을 벗어나면 다시 PIN을 물어본다
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        refreshAll()
    }

    // ---------- PIN 잠금 화면 ----------

    private fun showPinOverlayIfNeeded() {
        val overlay = findViewById<View>(R.id.pinOverlay)
        val needPin = prefs.hasPin() && !unlocked
        overlay.visibility = if (needPin) View.VISIBLE else View.GONE
        findViewById<View>(R.id.content).visibility = if (needPin) View.INVISIBLE else View.VISIBLE
        // 이 화면은 PIN 입력 중이거나 PIN으로 연 상태라서, 보고 있는 동안은 잠금을 미룬다
        PinGate.open()
        if (needPin) {
            val s = WineState.compute(this)
            findViewById<ImageView>(R.id.pinGlass).setImageBitmap(GlassRenderer.render(240, 320, s.fraction))
            findViewById<TextView>(R.id.pinTitle).text =
                if (s.isEmpty) "다 마셨어요. 부모님 PIN을 입력해 주세요" else "부모님 PIN을 입력해 주세요"
        }
    }

    private fun tryUnlock() {
        val input = findViewById<EditText>(R.id.pinInput)
        if (prefs.checkPin(input.text.toString())) {
            unlocked = true
            input.setText("")
            getSystemService(InputMethodManager::class.java)?.hideSoftInputFromWindow(input.windowToken, 0)
            showPinOverlayIfNeeded()
            refreshAll()
        } else {
            input.setText("")
            toast("PIN이 맞지 않아요")
        }
    }

    private fun showSetPinDialog() {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(60, 20, 60, 0)
        }
        fun field(hint: String) = EditText(this).apply {
            this.hint = hint
            inputType = InputType.TYPE_CLASS_NUMBER or InputType.TYPE_NUMBER_VARIATION_PASSWORD
        }
        val p1 = field("새 PIN (4~8자리 숫자)")
        val p2 = field("한 번 더 입력")
        box.addView(p1); box.addView(p2)
        AlertDialog.Builder(this)
            .setTitle(if (prefs.hasPin()) "PIN 바꾸기" else "PIN 설정")
            .setMessage("PIN을 정해두면 아이가 설정을 바꾸지 못해요.")
            .setView(box)
            .setPositiveButton("저장") { _, _ ->
                val a = p1.text.toString()
                when {
                    a.length !in 4..8 -> toast("4~8자리 숫자로 정해 주세요")
                    a != p2.text.toString() -> toast("두 PIN이 달라요")
                    else -> {
                        prefs.setPin(a)
                        unlocked = true
                        toast("PIN을 저장했어요")
                        refreshAll()
                    }
                }
            }
            .setNegativeButton("취소", null)
            .show()
    }

    // ---------- 동작 ----------

    private fun addBonus(min: Int) {
        prefs.bonusMinutesToday = prefs.bonusMinutesToday + min
        toast("오늘만 ${min}분 더 줬어요")
        refreshAll()
    }

    private fun openUsageSettings() {
        try {
            startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS, Uri.parse("package:$packageName")))
        } catch (e: Exception) {
            startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS))
        }
    }

    private fun pinWidget() {
        val mgr = getSystemService(AppWidgetManager::class.java)
        if (mgr != null && mgr.isRequestPinAppWidgetSupported) {
            mgr.requestPinAppWidget(ComponentName(this, WineWidget::class.java), null, null)
        } else {
            toast("홈 화면을 길게 눌러 위젯 → 와인타임을 추가해 주세요")
        }
    }

    private fun refreshAll() {
        WatchService.start(this)   // 서비스가 바로 다시 계산해서 위젯을 갱신한다

        val s = WineState.compute(this)
        findViewById<ImageView>(R.id.previewGlass).setImageBitmap(GlassRenderer.render(240, 320, s.fraction))
        findViewById<TextView>(R.id.previewRemaining).text = TimeText.headline(s)
        val bonus = prefs.bonusMinutesToday
        findViewById<TextView>(R.id.previewSub).text =
            TimeText.subline(s) + if (bonus > 0) "\n(오늘 +${bonus}분 포함)" else ""

        val usageOk = UsageTracker.hasPermission(this)
        val adminOk = AdminReceiver.isActive(this)
        val notifOk = Build.VERSION.SDK_INT < 33 ||
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        val batteryOk = getSystemService(PowerManager::class.java)?.isIgnoringBatteryOptimizations(packageName) == true

        setRow(R.id.statusUsage, R.id.btnUsage, usageOk, "사용 시간 읽기 (꼭 필요)")
        setRow(R.id.statusAdmin, R.id.btnAdmin, adminOk, "화면 잠그기 (잠금에 필요)")
        setRow(R.id.statusNotif, R.id.btnNotif, notifOk, "알림 보내기 (경고에 필요)")
        setRow(R.id.statusBattery, R.id.btnBattery, batteryOk, "배터리 최적화 제외 (꺼짐 방지)")

        findViewById<TextView>(R.id.statusPin).text =
            if (prefs.hasPin()) "PIN이 설정돼 있어요. 앱을 열 때마다 PIN을 물어봐요."
            else "아직 PIN이 없어요. 아이가 설정을 바꾸지 못하게 꼭 정해 주세요."
        findViewById<Button>(R.id.btnPin).text = if (prefs.hasPin()) "PIN 바꾸기" else "PIN 설정"
    }

    private fun setRow(textId: Int, btnId: Int, ok: Boolean, label: String) {
        findViewById<TextView>(textId).text = (if (ok) "✅ " else "⬜ ") + label
        findViewById<Button>(btnId).visibility = if (ok) View.GONE else View.VISIBLE
    }

    private fun toast(msg: String) = Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()
}
