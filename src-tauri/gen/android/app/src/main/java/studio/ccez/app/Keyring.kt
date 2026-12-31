package studio.ccez.app

import android.content.Context
import android.content.Intent
import android.net.Uri

/**
 * The DeepSeek key from ccez-keys, the owner's one holder of it (ccez-keys
 * docs/keyring.md; its provider name `deepseek`). Asked each time it's needed (a call into the
 * keyboard, a few ms), held only in memory, so a new key there is the
 * key here at once. Copied from ccez-tube (data/Keyring.kt).
 */
object Keyring {
    private val uri = Uri.parse("content://uk.ccez.keys.keyring")

    class Models private constructor(val flash: String, val pro: String) {
        companion object {
            private val modelId = Regex("deepseek-[A-Za-z0-9._-]{1,87}")

            fun parse(flash: String?, pro: String?): Models? {
                if (flash == null || pro == null || flash == pro) return null
                if (!modelId.matches(flash) || !modelId.matches(pro)) return null
                return Models(flash, pro)
            }
        }
    }

    sealed interface Answer {
        class Key(val key: String, val version: Int, val models: Models?) : Answer
        /** Allowed yet? The owner says, on ccez-keys' screen ([approve]). */
        data object Approve : Answer
        /** "none" (no key there for it), "denied", "locked" (before first unlock), "missing" (no ccez-keys). */
        data class No(val why: String) : Answer
    }

    /** Off the main thread. */
    fun key(ctx: Context, provider: String = "deepseek"): Answer = try {
        val b = ctx.contentResolver.call(uri, "key", provider, null)
        when (val s = b?.getString("status")) {
            "ok" -> b.getString("key")?.let {
                val names = if (provider == "deepseek")
                    Models.parse(b.getString("model"), b.getString("proModel")) else null
                Answer.Key(it, b.getInt("version"), names)
            } ?: Answer.No("none")
            "approve" -> Answer.Approve
            else -> Answer.No(s ?: "missing")
        }
    } catch (_: IllegalArgumentException) {
        Answer.No("missing") // no such provider: ccez-keys isn't installed (or is too old)
    } catch (_: SecurityException) {
        Answer.No("denied")
    } catch (_: Exception) {
        Answer.No("missing")
    }

    /** ccez-keys' yes/no screen, started for a result (it reads who asked from that). */
    fun approve(): Intent = Intent().setClassName("uk.ccez.keys", "uk.ccez.keys.keyring.Approve")
}
