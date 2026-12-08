package com.scaneye.app

import android.graphics.Bitmap
import android.graphics.Rect
import android.util.LruCache
import com.google.mlkit.common.model.DownloadConditions
import com.google.mlkit.nl.languageid.LanguageIdentification
import com.google.mlkit.nl.languageid.LanguageIdentificationOptions
import com.google.mlkit.nl.translate.TranslateLanguage
import com.google.mlkit.nl.translate.Translation
import com.google.mlkit.nl.translate.Translator
import com.google.mlkit.nl.translate.TranslatorOptions
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.label.ImageLabeler
import com.google.mlkit.vision.label.ImageLabeling
import com.google.mlkit.vision.label.defaults.ImageLabelerOptions
import com.google.mlkit.vision.objects.ObjectDetection
import com.google.mlkit.vision.objects.defaults.ObjectDetectorOptions
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.TextRecognizer
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions
import com.google.mlkit.vision.text.japanese.JapaneseTextRecognizerOptions
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import kotlinx.coroutines.tasks.await
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap

/** 한 프레임 분석 결과. 좌표는 캡처 Bitmap 기준이에요. */
data class ScanResult(
    val objects: List<FoundObject>,
    val texts: List<FoundText>,
    val scene: List<String>,
    val status: String?,
)

data class FoundObject(val box: Rect, val name: String, val confidence: Float)
data class FoundText(val box: Rect, val original: String, val translated: String, val lang: String)

/**
 * 모든 분석은 폰 안의 ML Kit 모델로 해요.
 * - 물체: 물체 탐지 → 박스마다 잘라서 이미지 라벨링(400여 종) → 한국어로 번역
 * - 외국어: 글자 인식 → 언어 감지 → 한국어 번역 (언어별 모델은 처음 한 번 다운로드)
 */
class Analyzer {

    private val objectDetector = ObjectDetection.getClient(
        ObjectDetectorOptions.Builder()
            .setDetectorMode(ObjectDetectorOptions.SINGLE_IMAGE_MODE)
            .enableMultipleObjects()
            .enableClassification()
            .build()
    )

    private val labeler: ImageLabeler = ImageLabeling.getClient(
        ImageLabelerOptions.Builder().setConfidenceThreshold(0.45f).build()
    )

    private val langId = LanguageIdentification.getClient(
        LanguageIdentificationOptions.Builder().setConfidenceThreshold(0.45f).build()
    )

    private val recognizers = HashMap<String, TextRecognizer>()

    private fun recognizer(script: String): TextRecognizer = recognizers.getOrPut(script) {
        when (script) {
            Prefs.SCRIPT_JA -> TextRecognition.getClient(JapaneseTextRecognizerOptions.Builder().build())
            Prefs.SCRIPT_ZH -> TextRecognition.getClient(ChineseTextRecognizerOptions.Builder().build())
            else -> TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        }
    }

    // ---- 번역기 관리 ----
    private val translators = ConcurrentHashMap<String, Translator>()
    private val ready = ConcurrentHashMap.newKeySet<String>()
    private val downloading = ConcurrentHashMap.newKeySet<String>()
    private val failed = ConcurrentHashMap.newKeySet<String>()
    private val cache = LruCache<String, String>(800)

    /** 번역 모델이 준비됐으면 번역기를, 아니면 다운로드를 걸어두고 null을 돌려줘요. */
    private fun translatorFor(src: String): Translator? {
        val t = translators.getOrPut(src) {
            Translation.getClient(
                TranslatorOptions.Builder()
                    .setSourceLanguage(src)
                    .setTargetLanguage(TranslateLanguage.KOREAN)
                    .build()
            )
        }
        if (src in ready) return t
        if (src !in downloading && src !in failed) {
            downloading.add(src)
            t.downloadModelIfNeeded(DownloadConditions.Builder().build())
                .addOnSuccessListener { ready.add(src); downloading.remove(src) }
                .addOnFailureListener { downloading.remove(src); failed.add(src) }
        }
        return null
    }

    /** 모델이 아직 없으면 null */
    private suspend fun translate(src: String, text: String): String? {
        val key = "$src|$text"
        cache.get(key)?.let { return it }
        val t = translatorFor(src) ?: return null
        val out = try { t.translate(text).await() } catch (e: Exception) { return null }
        cache.put(key, out)
        return out
    }

    /** 영어 라벨 → 한국어. 아직 모델이 없으면 영어 그대로. */
    private suspend fun labelKo(english: String): String =
        translate(TranslateLanguage.ENGLISH, english) ?: english

    /** 서비스 시작할 때 라벨 번역용 영어→한국어 모델을 미리 받아둬요. */
    fun warmUp() {
        translatorFor(TranslateLanguage.ENGLISH)
    }

    suspend fun analyze(bmp: Bitmap, prefs: Prefs): ScanResult {
        val input = InputImage.fromBitmap(bmp, 0)
        val objects = if (prefs.objects) findObjects(bmp, input) else emptyList()
        val scene = if (prefs.scene) describeScene(input) else emptyList()
        val texts = if (prefs.translate) findTexts(input, prefs.script) else emptyList()
        return ScanResult(objects, texts, scene, statusLine())
    }

    private suspend fun findObjects(bmp: Bitmap, input: InputImage): List<FoundObject> {
        val detected = try { objectDetector.process(input).await() } catch (e: Exception) { return emptyList() }
        val area = bmp.width.toFloat() * bmp.height
        val out = ArrayList<FoundObject>()
        for (obj in detected) {
            val b = Rect(obj.boundingBox)
            if (!b.intersect(0, 0, bmp.width, bmp.height)) continue
            val frac = b.width().toFloat() * b.height() / area
            // 너무 작거나 화면 전체를 덮는 박스는 의미가 없어서 빼요
            if (frac < 0.004f || frac > 0.85f || b.width() < 24 || b.height() < 24) continue

            val crop = Bitmap.createBitmap(bmp, b.left, b.top, b.width(), b.height())
            val labels = try {
                labeler.process(InputImage.fromBitmap(crop, 0)).await()
            } catch (e: Exception) {
                emptyList()
            }
            crop.recycle()

            val best = labels.maxByOrNull { it.confidence }
            val name: String
            val conf: Float
            if (best != null) {
                name = labelKo(best.text)
                conf = best.confidence
            } else {
                val coarse = obj.labels.maxByOrNull { it.confidence }
                name = coarse?.let { COARSE_KO[it.text] ?: labelKo(it.text) } ?: "물체"
                conf = coarse?.confidence ?: 0f
            }
            out.add(FoundObject(b, name, conf))
        }
        return out
    }

    private suspend fun describeScene(input: InputImage): List<String> {
        val labels = try { labeler.process(input).await() } catch (e: Exception) { return emptyList() }
        return labels.sortedByDescending { it.confidence }.take(3).map { labelKo(it.text) }.distinct()
    }

    private suspend fun findTexts(input: InputImage, script: String): List<FoundText> {
        val result = try { recognizer(script).process(input).await() } catch (e: Exception) { return emptyList() }
        val out = ArrayList<FoundText>()
        for (block in result.textBlocks.take(MAX_BLOCKS)) {
            val box = block.boundingBox ?: continue
            val text = block.text.replace('\n', ' ').trim()
            if (!worthTranslating(text)) continue

            val tag = try { langId.identifyLanguage(text).await() } catch (e: Exception) { continue }
            if (tag == "und") continue
            val src = TranslateLanguage.fromLanguageTag(tag) ?: continue
            if (src == TranslateLanguage.KOREAN) continue

            val translated = translate(src, text) ?: continue
            if (translated.equals(text, ignoreCase = true)) continue
            out.add(FoundText(box, text, translated, src))
        }
        return out
    }

    /** 숫자·기호뿐이거나 한글이 섞인 글은 번역하지 않아요. */
    private fun worthTranslating(text: String): Boolean {
        if (text.length < 2) return false
        var letters = 0
        for (ch in text) {
            if (ch in '가'..'힣' || ch in 'ㄱ'..'ㆎ') return false
            if (Character.isLetter(ch)) letters++
        }
        return letters >= 2
    }

    private fun statusLine(): String? {
        val d = downloading.toList()
        if (d.isNotEmpty()) {
            val names = d.joinToString(", ") { langName(it) }
            return "번역 모델 받는 중: $names"
        }
        val f = failed.toList()
        if (f.isNotEmpty()) {
            // 다음 기회에 다시 시도
            failed.clear()
            return "번역 모델을 못 받았어요 (인터넷 확인): " + f.joinToString(", ") { langName(it) }
        }
        return null
    }

    private fun langName(tag: String): String =
        Locale.forLanguageTag(tag).getDisplayLanguage(Locale.KOREAN).ifBlank { tag }

    fun close() {
        objectDetector.close()
        labeler.close()
        langId.close()
        recognizers.values.forEach { it.close() }
        translators.values.forEach { it.close() }
    }

    companion object {
        private const val MAX_BLOCKS = 30

        /** 물체 탐지 기본 모델의 대분류 */
        private val COARSE_KO = mapOf(
            "Fashion good" to "패션 잡화",
            "Food" to "음식",
            "Home good" to "생활용품",
            "Place" to "장소",
            "Plant" to "식물",
        )
    }
}
