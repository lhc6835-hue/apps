package com.scaneye.app

import android.graphics.Bitmap
import android.graphics.RectF
import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.net.UnknownHostException

data class AiAnswer(
    val name: String,
    val description: String,
    val text: String,
    val translation: String,
    /** 전체 화면 기준 0~1 비율 좌표 */
    val box: RectF?,
)

class AiException(message: String) : Exception(message)

/** Gemini / ChatGPT / Claude에 화면 이미지를 보내고 설명을 받아와요. */
object AiClient {

    private const val SYSTEM =
        "너는 사용자의 휴대폰 화면을 함께 보는 AI 안경이야. 사용자가 화면의 한 지점을 가리키면 " +
            "그 지점에 있는 대상을 알아보고 한국어로 친절하고 정확하게 알려줘. 반드시 JSON 객체 하나로만 답해."

    private fun userPrompt(extra: String): String {
        val base = """
첫 번째 이미지는 휴대폰 전체 화면이고, 빨간 원과 십자로 표시한 곳이 사용자가 가리킨 지점이야.
두 번째 이미지는 그 지점을 확대한 것이고, 이미지 한가운데가 가리킨 지점이야.
가리킨 지점 바로 아래에 있는 대상(물건, 사람, 동물, 음식, 장소, 글자, 아이콘, 버튼 등) 하나를 알아봐줘.
빨간 표시는 내가 그린 것이니 대상에 포함하지 마.

아래 형식의 JSON으로만 답해:
{
  "name": "대상 이름 (짧게, 알 수 있으면 브랜드·종류·모델까지 구체적으로)",
  "description": "무엇인지, 특징, 알아두면 좋은 정보를 2~4문장으로",
  "text": "대상에 적힌 글자 원문 (없으면 빈 문자열)",
  "translation": "그 글자가 외국어면 자연스러운 한국어 번역 (한국어거나 글자가 없으면 빈 문자열)",
  "box": [ymin, xmin, ymax, xmax]
}
box는 첫 번째 이미지에서 그 대상을 감싸는 사각형이고, 각 값은 이미지 크기를 1000으로 본 0~1000 사이 정수야.
""".trim()
        return if (extra.isBlank()) base else "$base\n\n추가 요청: ${extra.trim()}"
    }

    suspend fun ask(prefs: Prefs, full: Bitmap, zoom: Bitmap): AiAnswer = withContext(Dispatchers.IO) {
        val provider = prefs.provider
        val key = prefs.key(provider)
        if (key.isBlank()) throw AiException("앱 설정에서 ${Prefs.label(provider)} API 키를 넣어주세요.")
        val model = prefs.model(provider)
        val prompt = userPrompt(prefs.extra)
        val images = listOf(jpeg(full, 80), jpeg(zoom, 85))

        val raw = when (provider) {
            Prefs.OPENAI -> openai(key, model, prompt, images)
            Prefs.CLAUDE -> claude(key, model, prompt, images)
            else -> gemini(key, model, prompt, images)
        }
        parse(raw)
    }

    // ---------------- 제공사별 요청 ----------------

    private fun openai(key: String, model: String, prompt: String, images: List<String>): String {
        val content = JSONArray().put(JSONObject().put("type", "text").put("text", prompt))
        for (img in images) {
            content.put(
                JSONObject().put("type", "image_url").put(
                    "image_url",
                    JSONObject().put("url", "data:image/jpeg;base64,$img").put("detail", "high")
                )
            )
        }
        val body = JSONObject()
            .put("model", model)
            .put(
                "messages", JSONArray()
                    .put(JSONObject().put("role", "system").put("content", SYSTEM))
                    .put(JSONObject().put("role", "user").put("content", content))
            )
            .put("response_format", JSONObject().put("type", "json_object"))
        val res = post(
            "https://api.openai.com/v1/chat/completions",
            mapOf("Authorization" to "Bearer $key"),
            body
        )
        return res.getJSONArray("choices").getJSONObject(0).getJSONObject("message").optString("content")
    }

    private fun gemini(key: String, model: String, prompt: String, images: List<String>): String {
        val parts = JSONArray().put(JSONObject().put("text", prompt))
        for (img in images) {
            parts.put(
                JSONObject().put(
                    "inline_data",
                    JSONObject().put("mime_type", "image/jpeg").put("data", img)
                )
            )
        }
        val body = JSONObject()
            .put("systemInstruction", JSONObject().put("parts", JSONArray().put(JSONObject().put("text", SYSTEM))))
            .put("contents", JSONArray().put(JSONObject().put("role", "user").put("parts", parts)))
            .put("generationConfig", JSONObject().put("responseMimeType", "application/json"))
        val res = post(
            "https://generativelanguage.googleapis.com/v1beta/models/$model:generateContent",
            mapOf("x-goog-api-key" to key),
            body
        )
        val candidates = res.optJSONArray("candidates")
        if (candidates == null || candidates.length() == 0) {
            val reason = res.optJSONObject("promptFeedback")?.optString("blockReason").orEmpty()
            throw AiException("Gemini가 답을 주지 않았어요. $reason".trim())
        }
        val outParts = candidates.getJSONObject(0).optJSONObject("content")?.optJSONArray("parts")
            ?: throw AiException("Gemini 답이 비어 있어요.")
        val sb = StringBuilder()
        for (i in 0 until outParts.length()) {
            val p = outParts.getJSONObject(i)
            if (!p.optBoolean("thought")) sb.append(p.optString("text"))
        }
        return sb.toString()
    }

    private fun claude(key: String, model: String, prompt: String, images: List<String>): String {
        val content = JSONArray()
        for (img in images) {
            content.put(
                JSONObject().put("type", "image").put(
                    "source",
                    JSONObject().put("type", "base64").put("media_type", "image/jpeg").put("data", img)
                )
            )
        }
        content.put(JSONObject().put("type", "text").put("text", prompt))
        val body = JSONObject()
            .put("model", model)
            .put("max_tokens", 1024)
            .put("system", SYSTEM)
            .put("messages", JSONArray().put(JSONObject().put("role", "user").put("content", content)))
        val res = post(
            "https://api.anthropic.com/v1/messages",
            mapOf("x-api-key" to key, "anthropic-version" to "2023-06-01"),
            body
        )
        val arr = res.getJSONArray("content")
        val sb = StringBuilder()
        for (i in 0 until arr.length()) {
            val c = arr.getJSONObject(i)
            if (c.optString("type") == "text") sb.append(c.optString("text"))
        }
        return sb.toString()
    }

    // ---------------- 공통 ----------------

    private fun post(url: String, headers: Map<String, String>, body: JSONObject): JSONObject {
        val conn = URL(url).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = "POST"
            conn.connectTimeout = 15_000
            conn.readTimeout = 90_000
            conn.doOutput = true
            conn.setRequestProperty("Content-Type", "application/json")
            headers.forEach { (k, v) -> conn.setRequestProperty(k, v) }
            conn.outputStream.use { it.write(body.toString().toByteArray()) }

            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
            if (code !in 200..299) throw AiException(friendlyError(code, text))
            return JSONObject(text)
        } catch (e: AiException) {
            throw e
        } catch (e: UnknownHostException) {
            throw AiException("인터넷에 연결돼 있지 않아요.")
        } catch (e: SocketTimeoutException) {
            throw AiException("AI 응답이 너무 오래 걸려요. 잠시 후 다시 해보세요.")
        } catch (e: Exception) {
            throw AiException("요청 중 문제가 생겼어요: ${e.message}")
        } finally {
            conn.disconnect()
        }
    }

    private fun friendlyError(code: Int, body: String): String {
        val detail = try {
            val j = JSONObject(body)
            val err = j.opt("error")
            when (err) {
                is JSONObject -> err.optString("message")
                is String -> err
                else -> j.optString("message")
            }
        } catch (e: Exception) {
            body.take(200)
        }
        val head = when (code) {
            400 -> "요청이 거절됐어요. 모델 이름이나 키를 확인해 주세요."
            401, 403 -> "API 키가 맞지 않거나 권한이 없어요."
            404 -> "모델을 찾을 수 없어요. 설정에서 모델 이름을 확인해 주세요."
            429 -> "사용량 한도를 넘었어요. 잠시 후 다시 하거나 요금제를 확인해 주세요."
            in 500..599 -> "AI 서버에 문제가 있어요. 잠시 후 다시 해보세요."
            else -> "오류가 났어요 ($code)."
        }
        return if (detail.isBlank()) head else "$head\n\n$detail"
    }

    /** 답에서 JSON만 골라 읽어요 (```json 같은 포장이 붙어 와도 괜찮게) */
    private fun parse(raw: String): AiAnswer {
        val s = raw.indexOf('{')
        val e = raw.lastIndexOf('}')
        if (s < 0 || e <= s) {
            // JSON이 아니면 그냥 설명으로 보여줘요
            if (raw.isBlank()) throw AiException("AI 답이 비어 있어요.")
            return AiAnswer("결과", raw.trim(), "", "", null)
        }
        val j = try { JSONObject(raw.substring(s, e + 1)) } catch (ex: Exception) {
            return AiAnswer("결과", raw.trim(), "", "", null)
        }
        val box = j.optJSONArray("box")?.let { a ->
            if (a.length() != 4) return@let null
            val ymin = a.optDouble(0, -1.0); val xmin = a.optDouble(1, -1.0)
            val ymax = a.optDouble(2, -1.0); val xmax = a.optDouble(3, -1.0)
            if (listOf(ymin, xmin, ymax, xmax).any { it.isNaN() || it < 0 || it > 1000 }) return@let null
            if (xmax <= xmin || ymax <= ymin) return@let null
            RectF((xmin / 1000).toFloat(), (ymin / 1000).toFloat(), (xmax / 1000).toFloat(), (ymax / 1000).toFloat())
        }
        return AiAnswer(
            name = j.optString("name").ifBlank { "알 수 없음" },
            description = j.optString("description"),
            text = j.optString("text"),
            translation = j.optString("translation"),
            box = box,
        )
    }

    private fun jpeg(bmp: Bitmap, quality: Int): String {
        val out = ByteArrayOutputStream()
        bmp.compress(Bitmap.CompressFormat.JPEG, quality, out)
        return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
    }
}
