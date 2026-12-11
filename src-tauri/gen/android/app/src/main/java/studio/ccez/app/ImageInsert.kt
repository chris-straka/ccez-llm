package studio.ccez.app

import android.content.Context
import android.net.Uri
import android.os.Build
import android.util.Base64
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.webkit.WebView
import androidx.core.view.inputmethod.EditorInfoCompat
import androidx.core.view.inputmethod.InputConnectionCompat
import androidx.core.view.inputmethod.InputContentInfoCompat
import org.json.JSONArray
import org.json.JSONObject

/**
 * Pictures from the keyboard (owner, 2026-12-10: "I can't seem to paste
 * images"). The WebView offers keyboards images only in rich-text
 * editors, never in a textarea like the composer, so a keyboard's
 * picture (ccez-keys' screenshots, Gboard's clipboard) never arrived.
 * Every field the WebView opens now takes images; a committed one is
 * read here and handed to the page (`window.__ccezImagesIn`), which
 * attaches it like a picked file. RustWebView calls [connect] from its
 * onCreateInputConnection (WRY_RUSTWEBVIEW_CLASS_EXTENSION in the repo's
 * .cargo/config.toml), since wry writes that class itself.
 */
object ImageInsert {
  /** Larger pictures are left alone (the page would choke on them). */
  private const val MAX_BYTES = 25 * 1024 * 1024

  @JvmStatic
  fun connect(view: WebView, attrs: EditorInfo, ic: InputConnection?): InputConnection? {
    if (ic == null) return null
    EditorInfoCompat.setContentMimeTypes(attrs, arrayOf("image/*"))
    @Suppress("DEPRECATION")
    return InputConnectionCompat.createWrapper(ic, attrs) { info, flags, _ ->
      commit(view, info, flags)
    }
  }

  private fun commit(view: WebView, info: InputContentInfoCompat, flags: Int): Boolean {
    val mime = info.description.getMimeType(0) ?: return false
    if (!mime.startsWith("image/")) return false
    val grant = Build.VERSION.SDK_INT >= 25 &&
      (flags and InputConnectionCompat.INPUT_CONTENT_GRANT_READ_URI_PERMISSION) != 0
    if (grant) {
      try {
        info.requestPermission()
      } catch (e: Exception) {
        android.util.Log.w("CcezImageIn", "no read grant: ${e.message}")
        return false
      }
    }
    val bytes = try {
      read(view.context, info.contentUri)
    } finally {
      if (grant) runCatching { info.releasePermission() }
    }
    if (bytes == null) return false
    deliver(view, mime, bytes)
    return true
  }

  private fun read(ctx: Context, uri: Uri): ByteArray? = try {
    ctx.contentResolver.openInputStream(uri)?.use { input ->
      val out = java.io.ByteArrayOutputStream()
      val buf = ByteArray(64 * 1024)
      while (true) {
        val n = input.read(buf)
        if (n < 0) break
        out.write(buf, 0, n)
        if (out.size() > MAX_BYTES) return null
      }
      out.toByteArray()
    }
  } catch (e: Exception) {
    android.util.Log.w("CcezImageIn", "read failed: ${e.message}")
    null
  }

  private fun deliver(view: WebView, mime: String, bytes: ByteArray) {
    val ext = android.webkit.MimeTypeMap.getSingleton().getExtensionFromMimeType(mime) ?: "png"
    val item = JSONObject()
      .put("name", "image-${System.currentTimeMillis()}.$ext")
      .put("type", mime)
      .put("data", Base64.encodeToString(bytes, Base64.NO_WRAP))
    val json = JSONArray().put(item).toString()
    view.post {
      view.evaluateJavascript("window.__ccezImagesIn && window.__ccezImagesIn($json)", null)
    }
    android.util.Log.i("CcezImageIn", "picture in: $mime, ${bytes.size} bytes")
  }
}
