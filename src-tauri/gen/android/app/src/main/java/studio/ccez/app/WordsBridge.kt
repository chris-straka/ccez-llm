package studio.ccez.app

import android.content.Context
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.Job
import kotlinx.coroutines.job
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import uk.ccez.words.client.OfflineWords
import uk.ccez.words.client.Reading
import uk.ccez.words.client.Selection

/** All Binder calls run on a Tauri blocking worker. The SDK checks the
 * provider's certificate before sending any selected text to Words. */
object WordsBridge {
    @JvmStatic external fun nativeInit()
    @JvmStatic external fun nativeChanged()

    @Volatile private var app: Context? = null
    private val tasks = ConcurrentHashMap<String, Job>()
    private val observers = ConcurrentHashMap<String, AutoCloseable>()

    fun init(context: Context) {
        app = context.applicationContext
        nativeInit()
    }

    @JvmStatic fun call(json: String): String? {
        val context = app ?: return null
        return try {
            val args = JSONObject(json)
            val id = args.optString("id")
            when (val action = args.getString("action")) {
                "available" -> if (OfflineWords.available(context)) "android" else null
                "watch" -> {
                    observers.put(id, OfflineWords.observe(context) { nativeChanged() })?.close()
                    null
                }
                "close" -> {
                    observers.remove(id)?.close()
                    tasks.remove(id)?.cancel()
                    null
                }
                else -> runBlocking {
                    val job = coroutineContext.job
                    tasks[id] = job
                    try {
                        val tap = Selection.parse(args.getJSONObject("selection"))
                        when (action) {
                            "hint" -> OfflineWords.hint(context, tap, args.optBoolean("prepare"))
                            "resolve" -> OfflineWords.resolve(context, tap)?.meaning
                            "sync" -> OfflineWords.sync(context, tap)?.meaning
                            "invalidate" -> {
                                val expected = Reading.parse(args.getJSONObject("reading"))
                                OfflineWords.invalidate(context, tap, expected)
                                null
                            }
                            else -> null
                        }
                    } finally {
                        tasks.remove(id, job)
                    }
                }
            }
        } catch (_: Exception) {
            null
        }
    }
}
