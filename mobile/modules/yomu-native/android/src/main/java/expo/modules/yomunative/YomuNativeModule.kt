package expo.modules.yomunative

import android.app.DownloadManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Rect
import android.graphics.pdf.PdfRenderer
import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Environment
import android.webkit.CookieManager
import android.webkit.WebSettings
import android.webkit.WebView
import android.view.View
import android.view.ViewGroup
import expo.modules.kotlin.functions.Queues
import org.json.JSONObject
import be.stef.rar.Unrar5j
import be.stef.rar4.Rar4Extractor
import be.stef.rar5.Rar5Extractor
import org.apache.commons.compress.archivers.sevenz.SevenZFile
import org.apache.commons.compress.archivers.sevenz.SevenZArchiveEntry
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.ByteArrayInputStream
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.URLDecoder
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.Charset
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.zip.CRC32
import java.util.zip.Inflater
import java.util.zip.InflaterInputStream
import java.util.zip.ZipInputStream
import android.os.ParcelFileDescriptor

class YomuNativeModule : Module() {
  private val imageExtensions = setOf("jpg", "jpeg", "png", "webp", "gif", "avif")
  private val maxEntries = 4000
  private val maxExtractedBytes = 2L * 1024L * 1024L * 1024L
  private val maxCentralDirectoryBytes = 32L * 1024L * 1024L
  private val maxRemotePageBytes = 128L * 1024L * 1024L
  private val remoteIndexes = ConcurrentHashMap<String, RemoteZipIndex>()
  private val archiveCacheLock = Any()

  internal data class RemoteZipEntry(
    val name: String,
    val compressionMethod: Int,
    val crc32: Long,
    val compressedSize: Long,
    val uncompressedSize: Long,
    val localHeaderOffset: Long,
  )

  internal data class RemoteZipIndex(
    val sourceUrl: String,
    val resolvedUrl: String,
    val totalSize: Long,
    val entries: List<RemoteZipEntry>,
    val wifiOnly: Boolean = false,
  )

  private data class RangeResponse(val resolvedUrl: String, val totalSize: Long, val bytes: ByteArray)
  internal data class DownloadProbe(
    val resolvedUrl: String,
    val rangeSupported: Boolean,
    val challengeRequired: Boolean = false,
    val suggestedFileName: String? = null,
    val mimeType: String? = null,
  )

  override fun definition() = ModuleDefinition {
    Name("YomuNative")

    AsyncFunction("probeDownload") { url: String ->
      val result = probeDownload(url)
      mapOf(
        "resolvedUrl" to result.resolvedUrl,
        "rangeSupported" to result.rangeSupported,
        "challengeRequired" to result.challengeRequired,
        "suggestedFileName" to result.suggestedFileName,
        "mimeType" to result.mimeType,
      )
    }

    AsyncFunction("captureBrowserDownloads") { viewTag: Int ->
      val root = appContext.findView<View>(viewTag)
      val browser = findBrowser(root) ?: throw IllegalStateException("The file host browser is not ready")
      browser.setDownloadListener { url, _, _, _, _ ->
        val payload = JSONObject().put("downloadUrl", url).toString()
        browser.evaluateJavascript(
          "window.ReactNativeWebView.postMessage(" + JSONObject.quote("yomu-download|" + payload) + ");",
          null,
        )
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("hasChallengeClearance") { url: String ->
      browserCookies(url)?.split(';')?.any { it.trim().startsWith("cf_clearance=") } == true
    }

    AsyncFunction("enqueueDownload") { url: String, fileName: String, wifiOnly: Boolean ->
      val context = requireContext()
      val directory = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
        ?: throw IllegalStateException("App download directory is unavailable")
      directory.mkdirs()
      val destination = File(directory, safeFileName(fileName))
      val request = DownloadManager.Request(Uri.parse(url))
        .setTitle(fileName)
        .setDescription("Downloading for Yomu")
        .addRequestHeader("User-Agent", requestUserAgent())
        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
        .setDestinationUri(Uri.fromFile(destination))
        .setAllowedOverMetered(!wifiOnly)
        .setAllowedOverRoaming(false)
      browserCookies(url)?.let { request.addRequestHeader("Cookie", it) }
      val manager = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
      val id = manager.enqueue(request)
      mapOf("id" to id.toString(), "destinationUri" to Uri.fromFile(destination).toString())
    }

    AsyncFunction("queryDownload") { rawId: String ->
      val context = requireContext()
      val manager = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
      manager.query(DownloadManager.Query().setFilterById(rawId.toLong())).use { cursor ->
        if (!cursor.moveToFirst()) return@use mapOf(
          "id" to rawId, "state" to "cancelled", "bytesDownloaded" to 0L
        )
        val status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
        val downloaded = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR))
        val total = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES))
        val localUri = cursor.getString(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_LOCAL_URI))
        val reason = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON))
        val state = when (status) {
          DownloadManager.STATUS_SUCCESSFUL -> "completed"
          DownloadManager.STATUS_FAILED -> "failed"
          DownloadManager.STATUS_RUNNING -> "running"
          else -> "queued"
        }
        buildMap<String, Any?> {
          put("id", rawId)
          put("state", state)
          put("bytesDownloaded", downloaded)
          if (total >= 0) put("totalBytes", total)
          if (localUri != null) put("destinationUri", localUri)
          if (state == "failed") put("error", "Android DownloadManager error $reason")
        }
      }
    }

    AsyncFunction("cancelDownload") { rawId: String ->
      val manager = requireContext().getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
      manager.remove(rawId.toLong())
    }

    AsyncFunction("inspectArchive") { archiveUri: String, password: String? ->
      val file = localFileFor(Uri.parse(archiveUri))
      val format = archiveFormat(file)
      val cleanPassword = password?.takeIf { it.isNotEmpty() }
      if (format == "cbr" && cleanPassword == null && Unrar5j.isEncrypted(file.absolutePath)) {
        return@AsyncFunction mapOf(
          "pageCount" to 0,
          "format" to format,
          "valid" to false,
          "reason" to "This archive is password protected. Enter its password to open it.",
        )
      }
      val count = try {
        when (format) {
          "cbz" -> countZipImages(file)
          "cbr" -> countRarImages(file, cleanPassword)
          "7z" -> countSevenZipImages(file, cleanPassword)
          "epub" -> countZipImages(file)
          "pdf" -> countPdfPages(file)
          "folder" -> countFolderImages(file)
          "image" -> 1
          else -> 0
        }
      } catch (error: Exception) {
        if (format == "7z" && Regex("password|encrypted", RegexOption.IGNORE_CASE).containsMatchIn(error.message.orEmpty())) {
          return@AsyncFunction mapOf(
            "pageCount" to 0,
            "format" to format,
            "valid" to false,
            "reason" to "This archive is password protected. Enter its password to open it.",
          )
        }
        throw error
      }
      mapOf("pageCount" to count, "format" to format, "valid" to (count > 0))
    }

    AsyncFunction("prepareArchive") { archiveUri: String, itemId: String, password: String? ->
      val archive = localFileFor(Uri.parse(archiveUri))
      val destination = File(requireContext().cacheDir, "yomu-pages/${safeFileName(itemId)}")
      synchronized(archiveCacheLock) {
        val signature = "${archive.length()}:${archive.lastModified()}"
        val marker = File(destination, ".complete")
        if (marker.exists() && marker.readText() == signature) {
          val cached = destination.walkTopDown().filter { it.isFile && isImage(it.name) }.toList()
          if (cached.isNotEmpty()) return@synchronized naturalSort(cached).map { Uri.fromFile(it).toString() }
        }
        if (destination.exists()) destination.deleteRecursively()
        destination.mkdirs()
        try {
          val pages = when (archiveFormat(archive)) {
            "cbz" -> extractZip(archive, destination)
            "cbr" -> extractRar(archive, destination, password?.takeIf { it.isNotEmpty() })
            "7z" -> extractSevenZip(archive, destination, password?.takeIf { it.isNotEmpty() })
            "epub" -> extractZip(archive, destination)
            "pdf" -> renderPdf(archive, destination)
            "folder" -> extractFolder(archive, destination)
            "image" -> extractImage(archive, destination)
            else -> throw IllegalArgumentException("This file is not a supported comic format")
          }
          if (pages.isEmpty()) throw IllegalArgumentException("Archive contains no readable pages")
          marker.writeText(signature)
          naturalSort(pages).map { Uri.fromFile(it).toString() }
        } catch (error: Exception) {
          destination.deleteRecursively()
          throw error
        }
      }
    }

    AsyncFunction("clearArchiveCache") { itemId: String ->
      File(requireContext().cacheDir, "yomu-pages/${safeFileName(itemId)}").deleteRecursively()
      clearPanelCache(itemId)
    }

    AsyncFunction("preparePanels") { pageUri: String, cacheKey: String ->
      preparePanels(pageUri, cacheKey)
    }

    AsyncFunction("inspectRemoteCbz") { sourceUrl: String, sessionId: String, wifiOnly: Boolean ->
      val index = inspectRemoteCbz(sourceUrl, wifiOnly)
      remoteIndexes[sessionId] = index
      remotePageDirectory(sessionId).mkdirs()
      mapOf("pageCount" to index.entries.size, "format" to "cbz", "rangeSupported" to true)
    }

    AsyncFunction("prepareRemotePage") { sourceUrl: String, sessionId: String, pageIndex: Int, wifiOnly: Boolean ->
      val index = remoteIndexes[sessionId]?.takeIf { it.sourceUrl == sourceUrl && it.wifiOnly == wifiOnly }
        ?: inspectRemoteCbz(sourceUrl, wifiOnly).also {
        remoteIndexes[sessionId] = it
      }
      prepareRemotePage(index, sessionId, pageIndex)
    }

    AsyncFunction("clearRemoteCache") { sessionId: String ->
      remoteIndexes.remove(sessionId)
      File(requireContext().cacheDir, "yomu-streams/${safeFileName(sessionId)}").deleteRecursively()
      clearPanelCache(sessionId)
    }
  }

  private fun findBrowser(view: View?): WebView? {
    if (view is WebView) return view
    if (view is ViewGroup) {
      for (index in 0 until view.childCount) {
        findBrowser(view.getChildAt(index))?.let { return it }
      }
    }
    return null
  }

  private val downloadUserAgent = "Yomu/0.1 (Android comic reader)"

  private fun requestUserAgent(): String = runCatching {
    WebSettings.getDefaultUserAgent(requireContext())
  }.getOrDefault(downloadUserAgent)

  private fun browserCookies(url: String): String? = runCatching {
    CookieManager.getInstance().getCookie(url)?.takeIf { it.isNotBlank() }
  }.getOrNull()

  private fun addBrowserSessionHeaders(connection: HttpURLConnection, url: URL) {
    connection.setRequestProperty("User-Agent", requestUserAgent())
    browserCookies(url.toString())?.let { connection.setRequestProperty("Cookie", it) }
  }

  private fun suggestedFileName(connection: HttpURLConnection, url: URL): String? {
    val disposition = connection.getHeaderField("Content-Disposition").orEmpty()
    val encoded = Regex("filename\\*=UTF-8''([^;]+)", RegexOption.IGNORE_CASE)
      .find(disposition)?.groupValues?.getOrNull(1)
    val plain = Regex("filename\\s*=\\s*\\\"?([^\\\";]+)", RegexOption.IGNORE_CASE)
      .find(disposition)?.groupValues?.getOrNull(1)
    val fromHeader = encoded?.let { runCatching { URLDecoder.decode(it, "UTF-8") }.getOrNull() } ?: plain
    val fromUrl = url.path.substringAfterLast('/').takeIf { it.isNotBlank() }
    return (fromHeader ?: fromUrl)?.trim()?.let { safeFileName(it) }?.takeIf { it.isNotBlank() }
  }

  internal fun probeDownload(rawUrl: String): DownloadProbe {
    var currentUrl = URL(rawUrl)
    repeat(6) { redirectCount ->
      if (currentUrl.protocol !in listOf("https", "http")) {
        throw IllegalArgumentException("The download redirect uses an unsupported protocol")
      }
      val connection = (currentUrl.openConnection() as HttpURLConnection).apply {
        instanceFollowRedirects = false
        connectTimeout = 15_000
        readTimeout = 15_000
        requestMethod = "GET"
        setRequestProperty("Range", "bytes=0-0")
        setRequestProperty("Accept-Encoding", "identity")
        addBrowserSessionHeaders(this, currentUrl)
      }
      try {
        val status = connection.responseCode
        if (status in 300..399) {
          if (redirectCount == 5) throw IllegalArgumentException("The download link redirected too many times")
          val location = connection.getHeaderField("Location")
            ?: throw IllegalArgumentException("The download redirect is missing its destination")
          currentUrl = URL(currentUrl, location)
          return@repeat
        }
        if (status == HttpURLConnection.HTTP_FORBIDDEN) {
          if (connection.getHeaderField("cf-mitigated")?.equals("challenge", ignoreCase = true) == true) {
            return DownloadProbe(currentUrl.toString(), false, challengeRequired = true)
          }
          throw IllegalStateException("This file server denied access (403). Try another copy or open this issue in your browser.")
        }
        if (status !in listOf(HttpURLConnection.HTTP_OK, HttpURLConnection.HTTP_PARTIAL)) {
          throw IllegalStateException("The file server returned HTTP $status. Try another copy.")
        }
        val contentType = connection.contentType.orEmpty().lowercase(Locale.ROOT)
        val attachment = connection.getHeaderField("Content-Disposition")
          .orEmpty().trim().startsWith("attachment", ignoreCase = true)
        if ((contentType.contains("text/html") || contentType.contains("application/xhtml+xml")) && !attachment) {
          throw IllegalStateException("This link returned a web page instead of a downloadable file. Open the host and use its download button.")
        }
        return DownloadProbe(
          currentUrl.toString(),
          status == HttpURLConnection.HTTP_PARTIAL,
          suggestedFileName = suggestedFileName(connection, currentUrl),
          mimeType = contentType.substringBefore(';').trim().ifBlank { null },
        )
      } finally {
        connection.disconnect()
      }
    }
    throw IllegalArgumentException("The download link could not be resolved")
  }

  private fun requireContext(): Context = appContext.reactContext
    ?: throw IllegalStateException("React context is unavailable")

  private fun safeFileName(value: String): String = value.replace(Regex("[^A-Za-z0-9._-]"), "-").take(140)

  private fun localFileFor(uri: Uri): File {
    if (uri.scheme == "file" || uri.scheme == null) return File(uri.path ?: uri.toString())
    val temp = File.createTempFile("yomu-import-", ".archive", requireContext().cacheDir)
    requireContext().contentResolver.openInputStream(uri).use { input ->
      requireNotNull(input) { "Could not open archive" }
      FileOutputStream(temp).use { output -> input.copyTo(output) }
    }
    return temp
  }

  private fun archiveFormat(file: File): String {
    if (file.isDirectory) return "folder"
    val extension = file.extension.lowercase(Locale.US)
    if (imageExtensions.contains(extension)) return "image"
    FileInputStream(file).use { input ->
      val signature = ByteArray(8)
      input.read(signature)
      if (signature[0] == 'P'.code.toByte() && signature[1] == 'K'.code.toByte()) {
        return if (extension == "epub" || isEpubZip(file)) "epub" else "cbz"
      }
      if (signature.take(4).toByteArray().contentEquals(byteArrayOf(0x52, 0x61, 0x72, 0x21))) return "cbr"
      if (signature.take(4).toByteArray().contentEquals(byteArrayOf(0x25, 0x50, 0x44, 0x46))) return "pdf"
      if (signature.take(6).toByteArray().contentEquals(byteArrayOf(0x37, 0x7a, 0xbc.toByte(), 0xaf.toByte(), 0x27, 0x1c))) return "7z"
    }
    return when (extension) {
      "zip", "cbz" -> "cbz"
      "rar", "cbr" -> "cbr"
      "7z" -> "7z"
      "epub" -> "epub"
      "pdf" -> "pdf"
      else -> "unknown"
    }
  }

  private fun isImage(name: String): Boolean = imageExtensions.contains(name.substringAfterLast('.', "").lowercase(Locale.US))

  private fun isEpubZip(file: File): Boolean {
    return runCatching {
      ZipInputStream(FileInputStream(file)).use { zip ->
        while (true) {
          val entry = zip.nextEntry ?: break
          if (entry.name == "mimetype") {
            return@use zip.readBytes().toString(Charsets.UTF_8).trim() == "application/epub+zip"
          }
        }
        false
      }
    }.getOrDefault(false)
  }

  private fun countZipImages(file: File): Int {
    var count = 0
    ZipInputStream(FileInputStream(file)).use { zip ->
      while (true) {
        val entry = zip.nextEntry ?: break
        if (!entry.isDirectory && isImage(entry.name)) count++
        if (count > maxEntries) throw IllegalArgumentException("Archive contains too many pages")
      }
    }
    return count
  }

  private fun countRarImages(file: File, password: String? = null): Int {
    val temporary = File.createTempFile("yomu-rar-inspect-", "", requireContext().cacheDir)
    temporary.delete()
    temporary.mkdirs()
    return try {
      return extractRar(file, temporary, password).size
    } finally {
      temporary.deleteRecursively()
    }
  }

  private fun countFolderImages(folder: File): Int {
    val pages = folder.walkTopDown().filter { it.isFile && isImage(it.name) }.toList()
    if (pages.size > maxEntries) throw IllegalArgumentException("Folder contains too many pages")
    return pages.size
  }

  private fun countSevenZipImages(file: File, password: String? = null): Int {
    var count = 0
    openSevenZip(file, password).use { archive ->
      while (true) {
        val entry = archive.nextEntry ?: break
        if (!entry.isDirectory && isImage(entry.name)) count++
        if (count > maxEntries) throw IllegalArgumentException("Archive contains too many pages")
      }
    }
    return count
  }

  private fun countPdfPages(file: File): Int {
    ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY).use { descriptor ->
      PdfRenderer(descriptor).use { renderer -> return renderer.pageCount }
    }
  }

  private fun safeOutput(destination: File, entryName: String): File {
    val output = File(destination, entryName).canonicalFile
    if (!output.path.startsWith(destination.canonicalPath + File.separator)) {
      throw IllegalArgumentException("Archive contains an unsafe path")
    }
    return output
  }

  private fun extractZip(file: File, destination: File): List<File> {
    val pages = mutableListOf<File>()
    var total = 0L
    ZipInputStream(FileInputStream(file)).use { zip ->
      while (true) {
        val entry = zip.nextEntry ?: break
        if (entry.isDirectory || !isImage(entry.name)) continue
        if (pages.size >= maxEntries) throw IllegalArgumentException("Archive contains too many pages")
        val output = safeOutput(destination, entry.name)
        output.parentFile?.mkdirs()
        FileOutputStream(output).use { stream ->
          val buffer = ByteArray(64 * 1024)
          while (true) {
            val read = zip.read(buffer)
            if (read <= 0) break
            total += read
            if (total > maxExtractedBytes) throw IllegalArgumentException("Archive is too large to extract safely")
            stream.write(buffer, 0, read)
          }
        }
        pages.add(output)
      }
    }
    return pages
  }

  private fun extractFolder(folder: File, destination: File): List<File> {
    val pages = folder.walkTopDown().filter { it.isFile && isImage(it.name) }.toList()
    if (pages.size > maxEntries) throw IllegalArgumentException("Folder contains too many pages")
    var total = 0L
    return pages.mapIndexed { index, source ->
      total += source.length()
      if (total > maxExtractedBytes) throw IllegalArgumentException("Folder is too large to read safely")
      val output = File(destination, "%05d-%s".format(Locale.US, index, safeFileName(source.name)))
      output.parentFile?.mkdirs()
      FileInputStream(source).use { input -> FileOutputStream(output).use { input.copyTo(it) } }
      output
    }
  }

  private fun extractImage(image: File, destination: File): List<File> {
    val output = File(destination, "00000-${safeFileName(image.name)}")
    FileInputStream(image).use { input -> FileOutputStream(output).use { input.copyTo(it) } }
    return listOf(output)
  }

  private fun clearPanelCache(prefix: String) {
    val root = File(requireContext().cacheDir, "yomu-panels")
    root.listFiles()?.filter { it.name.startsWith(safeFileName(prefix)) }?.forEach { it.deleteRecursively() }
  }

  private fun preparePanels(pageUri: String, cacheKey: String): List<String> {
    val source = localFileFor(Uri.parse(pageUri))
    val root = File(requireContext().cacheDir, "yomu-panels/${safeFileName(cacheKey)}")
    val marker = File(root, ".complete")
    if (marker.exists()) return root.listFiles()?.filter { it.isFile && it.name.endsWith(".jpg") }?.sortedBy { it.name }?.map { Uri.fromFile(it).toString() } ?: emptyList()
    root.deleteRecursively()
    root.mkdirs()
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(source.absolutePath, bounds)
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return listOf(pageUri)
    val options = BitmapFactory.Options()
    var sample = 1
    while (maxOf(bounds.outWidth, bounds.outHeight) / sample > 1600) sample *= 2
    options.inSampleSize = sample
    options.inPreferredConfig = Bitmap.Config.RGB_565
    val bitmap = BitmapFactory.decodeFile(source.absolutePath, options) ?: return listOf(pageUri)
    return try {
      val rects = detectPanelRects(bitmap)
      if (rects.size <= 1 || rects.size > 40) return listOf(pageUri)
      val outputs = rects.mapIndexed { index, rect ->
        val crop = Bitmap.createBitmap(bitmap, rect.left, rect.top, rect.width(), rect.height())
        val output = File(root, "%04d.jpg".format(Locale.US, index))
        FileOutputStream(output).use { crop.compress(Bitmap.CompressFormat.JPEG, 95, it) }
        crop.recycle()
        Uri.fromFile(output).toString()
      }
      marker.writeText("${source.length()}:${source.lastModified()}")
      outputs
    } finally {
      bitmap.recycle()
    }
  }

  private fun detectPanelRects(bitmap: Bitmap): List<Rect> {
    val width = bitmap.width
    val height = bitmap.height
    val darkPage = listOf(bitmap.getPixel(0, 0), bitmap.getPixel(width - 1, 0), bitmap.getPixel(0, height - 1), bitmap.getPixel(width - 1, height - 1))
      .map { (Color.red(it) + Color.green(it) + Color.blue(it)) / 3 }
      .average() < 45
    fun background(pixel: Int): Boolean {
      val value = (Color.red(pixel) + Color.green(pixel) + Color.blue(pixel)) / 3
      return value > 244 || (darkPage && value < 18)
    }
    fun runs(blank: BooleanArray): List<IntRange> {
      val result = mutableListOf<IntRange>()
      var start = -1
      val minimum = maxOf(3, blank.size / 300)
      blank.forEachIndexed { index, empty ->
        if (empty && start < 0) start = index
        if ((!empty || index == blank.lastIndex) && start >= 0) {
          val end = if (empty && index == blank.lastIndex) index else index - 1
          if (end - start + 1 >= minimum) result.add(start..end)
          start = -1
        }
      }
      return result
    }
    val horizontal = BooleanArray(height) { y ->
      var empty = 0
      for (x in 0 until width) if (background(bitmap.getPixel(x, y))) empty++
      empty >= width * 0.985
    }
    val rowGutters = runs(horizontal)
    val rowRanges = mutableListOf<IntRange>()
    var top = 0
    rowGutters.forEach { gutter ->
      if (gutter.first > top) rowRanges.add(top until gutter.first)
      top = gutter.last + 1
    }
    if (top < height) rowRanges.add(top until height)
    val rects = mutableListOf<Rect>()
    rowRanges.filter { it.last - it.first > 8 }.forEach { row ->
      val vertical = BooleanArray(width) { x ->
        var empty = 0
        for (y in row) if (background(bitmap.getPixel(x, y))) empty++
        empty >= (row.last - row.first + 1) * 0.94
      }
      val gutters = runs(vertical)
      var left = 0
      gutters.forEach { gutter ->
        if (gutter.first > left) rects.add(Rect(left, row.first, gutter.first, row.last + 1))
        left = gutter.last + 1
      }
      if (left < width) rects.add(Rect(left, row.first, width, row.last + 1))
    }
    return rects.filter { it.width() > width / 30 && it.height() > height / 30 }
  }

  private fun extractSevenZip(file: File, destination: File, password: String? = null): List<File> {
    val pages = mutableListOf<File>()
    var total = 0L
    openSevenZip(file, password).use { archive ->
      while (true) {
        val entry = archive.nextEntry ?: break
        if (entry.isDirectory || !isImage(entry.name)) continue
        if (pages.size >= maxEntries) throw IllegalArgumentException("Archive contains too many pages")
        validateArchivePath(entry.name.replace('\\', '/'))
        val output = safeOutput(destination, entry.name)
        output.parentFile?.mkdirs()
        FileOutputStream(output).use { stream ->
          val buffer = ByteArray(64 * 1024)
          while (true) {
            val read = archive.read(buffer)
            if (read <= 0) break
            total += read
            if (total > maxExtractedBytes) throw IllegalArgumentException("Archive is too large to extract safely")
            stream.write(buffer, 0, read)
          }
        }
        pages.add(output)
      }
    }
    return pages
  }

  private fun openSevenZip(file: File, password: String?): SevenZFile {
    return if (password.isNullOrEmpty()) SevenZFile(file) else SevenZFile(file, password.toCharArray())
  }

  private fun renderPdf(file: File, destination: File): List<File> {
    val pages = mutableListOf<File>()
    ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY).use { descriptor ->
      PdfRenderer(descriptor).use { renderer ->
        if (renderer.pageCount > maxEntries) throw IllegalArgumentException("PDF contains too many pages")
        for (index in 0 until renderer.pageCount) {
          renderer.openPage(index).use { page ->
            val scale = minOf(1f, 2048f / maxOf(page.width, page.height).toFloat())
            val width = (page.width * scale).toInt().coerceAtLeast(1)
            val height = (page.height * scale).toInt().coerceAtLeast(1)
            val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
            bitmap.eraseColor(Color.WHITE)
            page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
            val output = File(destination, "%05d.png".format(Locale.US, index))
            FileOutputStream(output).use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
            bitmap.recycle()
            pages.add(output)
          }
        }
      }
    }
    return pages
  }

  private fun extractRar(file: File, destination: File, password: String? = null): List<File> {
    if (password == null && Unrar5j.isEncrypted(file.absolutePath)) {
      throw IllegalArgumentException("This archive is password protected. Enter its password to open it.")
    }
    destination.mkdirs()
    Rar4Extractor.showProgress = false
    Rar5Extractor.showProgress = false
    val result = try {
      Unrar5j.extract(file.absolutePath, destination.absolutePath, null, password)
    } catch (error: Exception) {
      throw IllegalArgumentException(
        "Could not read this RAR archive. The password may be incorrect or another volume may be missing.",
        error,
      )
    }
    val failedImages = result.failedFiles.count { isImage(it) }
    if (failedImages > 0) {
      throw IllegalArgumentException("Could not read this RAR archive. The password may be incorrect or another volume may be missing.")
    }
    val pages = destination.walkTopDown().filter { it.isFile && isImage(it.name) }.toList()
    if (pages.size > maxEntries) throw IllegalArgumentException("Archive contains too many pages")
    var total = 0L
    for (page in pages) {
      if (!page.canonicalPath.startsWith(destination.canonicalPath + File.separator)) {
        throw IllegalArgumentException("Archive contains an unsafe path")
      }
      total += page.length()
      if (total > maxExtractedBytes) throw IllegalArgumentException("Archive is too large to extract safely")
    }
    if (pages.isEmpty()) {
      throw IllegalArgumentException("Could not read this RAR archive. The password may be incorrect or another volume may be missing.")
    }
    destination.walkTopDown()
      .filter { it.isFile && !isImage(it.name) }
      .forEach { it.delete() }
    return pages
  }

  private fun remotePageDirectory(sessionId: String): File =
    File(requireContext().cacheDir, "yomu-streams/${safeFileName(sessionId)}/pages")

  internal fun inspectRemoteCbz(sourceUrl: String, wifiOnly: Boolean = false): RemoteZipIndex {
    val probe = fetchRange(sourceUrl, 0, 0, wifiOnly)
    val totalSize = probe.totalSize
    if (totalSize < 22L) throw IllegalArgumentException("The remote file is not a readable CBZ archive")

    val tailLength = minOf(totalSize, 65_557L)
    val tailStart = totalSize - tailLength
    val tail = fetchRange(probe.resolvedUrl, tailStart, totalSize - 1, wifiOnly).bytes
    var eocdOffset = -1
    for (offset in tail.size - 22 downTo 0) {
      if (littleUInt(tail, offset) == 0x06054b50L) {
        val commentLength = littleUShort(tail, offset + 20)
        if (offset + 22 + commentLength <= tail.size) {
          eocdOffset = offset
          break
        }
      }
    }
    if (eocdOffset < 0) throw IllegalArgumentException("The remote file is not a standard CBZ archive")

    val diskNumber = littleUShort(tail, eocdOffset + 4)
    val directoryDisk = littleUShort(tail, eocdOffset + 6)
    val entriesOnDisk = littleUShort(tail, eocdOffset + 8)
    val entryCount = littleUShort(tail, eocdOffset + 10)
    val directorySize = littleUInt(tail, eocdOffset + 12)
    val directoryOffset = littleUInt(tail, eocdOffset + 16)
    if (diskNumber != 0 || directoryDisk != 0 || entriesOnDisk != entryCount) {
      throw IllegalArgumentException("Multipart CBZ archives cannot be streamed")
    }
    if (entryCount == 0 || entryCount == 0xffff || directorySize == 0xffffffffL || directoryOffset == 0xffffffffL) {
      throw IllegalArgumentException("ZIP64 or empty CBZ archives must finish downloading before reading")
    }
    if (entryCount > maxEntries || directorySize > maxCentralDirectoryBytes) {
      throw IllegalArgumentException("The CBZ directory is too large to stream safely")
    }
    if (directoryOffset < 0 || directorySize <= 0 || directoryOffset + directorySize > totalSize) {
      throw IllegalArgumentException("The remote CBZ directory is corrupt")
    }

    val central = fetchRange(probe.resolvedUrl, directoryOffset, directoryOffset + directorySize - 1, wifiOnly).bytes
    val entries = parseCentralDirectory(central, entryCount, totalSize)
    if (entries.isEmpty()) throw IllegalArgumentException("No readable image pages were found in this CBZ")
    return RemoteZipIndex(sourceUrl, probe.resolvedUrl, totalSize, entries.sortedWith { a, b -> naturalCompare(a.name, b.name) }, wifiOnly)
  }

  internal fun parseCentralDirectory(bytes: ByteArray, expectedEntries: Int, archiveSize: Long): List<RemoteZipEntry> {
    val pages = mutableListOf<RemoteZipEntry>()
    var offset = 0
    var entriesRead = 0
    var totalUncompressed = 0L
    while (entriesRead < expectedEntries) {
      if (offset + 46 > bytes.size || littleUInt(bytes, offset) != 0x02014b50L) {
        throw IllegalArgumentException("The remote CBZ directory is corrupt")
      }
      val flags = littleUShort(bytes, offset + 8)
      val method = littleUShort(bytes, offset + 10)
      val crc = littleUInt(bytes, offset + 16)
      val compressedSize = littleUInt(bytes, offset + 20)
      val uncompressedSize = littleUInt(bytes, offset + 24)
      val nameLength = littleUShort(bytes, offset + 28)
      val extraLength = littleUShort(bytes, offset + 30)
      val commentLength = littleUShort(bytes, offset + 32)
      val diskStart = littleUShort(bytes, offset + 34)
      val localOffset = littleUInt(bytes, offset + 42)
      val next = offset + 46L + nameLength + extraLength + commentLength
      if (next > bytes.size) throw IllegalArgumentException("The remote CBZ directory is truncated")
      if ((flags and 0x1) != 0) throw IllegalArgumentException("Encrypted CBZ archives cannot be streamed")
      if (diskStart != 0) throw IllegalArgumentException("Multipart CBZ archives cannot be streamed")
      if (compressedSize == 0xffffffffL || uncompressedSize == 0xffffffffL || localOffset == 0xffffffffL) {
        throw IllegalArgumentException("ZIP64 CBZ archives must finish downloading before reading")
      }
      val charset = if ((flags and 0x800) != 0) Charsets.UTF_8 else Charset.forName("CP437")
      val name = String(bytes, offset + 46, nameLength, charset).replace('\\', '/')
      validateArchivePath(name)
      if (!name.endsWith('/') && isImage(name)) {
        if (method != 0 && method != 8) throw IllegalArgumentException("This CBZ uses an unsupported compression method")
        if (compressedSize > maxRemotePageBytes || uncompressedSize > maxRemotePageBytes) {
          throw IllegalArgumentException("A page is too large to stream safely")
        }
        if (localOffset + 30 > archiveSize) throw IllegalArgumentException("The remote CBZ contains an invalid page offset")
        totalUncompressed += uncompressedSize
        if (totalUncompressed > maxExtractedBytes) throw IllegalArgumentException("The CBZ is too large to extract safely")
        pages.add(RemoteZipEntry(name, method, crc, compressedSize, uncompressedSize, localOffset))
      }
      offset = next.toInt()
      entriesRead++
    }
    if (pages.size > maxEntries) throw IllegalArgumentException("Archive contains too many pages")
    return pages
  }

  private fun prepareRemotePage(index: RemoteZipIndex, sessionId: String, pageIndex: Int): String {
    if (pageIndex !in index.entries.indices) throw IndexOutOfBoundsException("Page ${pageIndex + 1} is outside this comic")
    val entry = index.entries[pageIndex]
    val extension = entry.name.substringAfterLast('.', "jpg").lowercase(Locale.US)
    val directory = remotePageDirectory(sessionId).also { it.mkdirs() }
    val output = File(directory, "%05d.%s".format(Locale.US, pageIndex, extension))
    if (output.isFile && output.length() == entry.uncompressedSize) return Uri.fromFile(output).toString()

    val temp = File(directory, output.name + ".part")
    if (temp.exists()) temp.delete()
    try {
      FileOutputStream(temp).use { destination -> writeRemotePage(index, pageIndex, destination) }
    } catch (error: Throwable) {
      temp.delete()
      throw error
    }
    if (output.exists()) output.delete()
    if (!temp.renameTo(output)) {
      temp.delete()
      throw IllegalStateException("Could not save the streamed page")
    }
    return Uri.fromFile(output).toString()
  }

  internal fun writeRemotePage(index: RemoteZipIndex, pageIndex: Int, destination: OutputStream): Long {
    if (pageIndex !in index.entries.indices) throw IndexOutOfBoundsException("Page ${pageIndex + 1} is outside this comic")
    val entry = index.entries[pageIndex]
    val localHeader = fetchRange(index.resolvedUrl, entry.localHeaderOffset, entry.localHeaderOffset + 29, index.wifiOnly).bytes
    if (littleUInt(localHeader, 0) != 0x04034b50L) throw IllegalArgumentException("The remote CBZ page header is corrupt")
    val nameLength = littleUShort(localHeader, 26)
    val extraLength = littleUShort(localHeader, 28)
    val dataStart = entry.localHeaderOffset + 30L + nameLength + extraLength
    if (dataStart < 0 || dataStart + entry.compressedSize > index.totalSize) {
      throw IllegalArgumentException("The remote CBZ page range is invalid")
    }
    val compressed = if (entry.compressedSize == 0L) ByteArray(0) else {
      fetchRange(index.resolvedUrl, dataStart, dataStart + entry.compressedSize - 1, index.wifiOnly).bytes
    }
    val crc = CRC32()
    val input: InputStream = if (entry.compressionMethod == 0) {
      ByteArrayInputStream(compressed)
    } else {
      InflaterInputStream(ByteArrayInputStream(compressed), Inflater(true), 64 * 1024)
    }
    val written = input.use { copyPage(it, destination, crc) }
    if (written != entry.uncompressedSize || crc.value != entry.crc32) {
      throw IllegalArgumentException("The streamed page failed archive validation")
    }
    return written
  }

  private fun copyPage(input: InputStream, output: OutputStream, crc: CRC32): Long {
    val buffer = ByteArray(64 * 1024)
    var total = 0L
    while (true) {
      val count = input.read(buffer)
      if (count < 0) break
      if (count == 0) continue
      total += count
      if (total > maxRemotePageBytes) throw IllegalArgumentException("A page is too large to stream safely")
      crc.update(buffer, 0, count)
      output.write(buffer, 0, count)
    }
    return total
  }

  private fun fetchRange(rawUrl: String, start: Long, end: Long, wifiOnly: Boolean): RangeResponse {
    if (start < 0 || end < start || end - start + 1 > maxOf(maxRemotePageBytes, maxCentralDirectoryBytes, 65_557L)) {
      throw IllegalArgumentException("Invalid remote byte range")
    }
    var currentUrl = URL(rawUrl)
    repeat(6) { redirectCount ->
      if (wifiOnly) requireWifiConnection()
      if (currentUrl.protocol != "https" && currentUrl.protocol != "http") {
        throw IllegalArgumentException("The download redirect uses an unsupported protocol")
      }
      val connection = (currentUrl.openConnection() as HttpURLConnection).apply {
        instanceFollowRedirects = false
        connectTimeout = 15_000
        readTimeout = 30_000
        requestMethod = "GET"
        setRequestProperty("Range", "bytes=$start-$end")
        setRequestProperty("Accept-Encoding", "identity")
        addBrowserSessionHeaders(this, currentUrl)
      }
      try {
        val status = connection.responseCode
        if (status in 300..399) {
          if (redirectCount == 5) throw IllegalArgumentException("The download link redirected too many times")
          val location = connection.getHeaderField("Location") ?: throw IllegalArgumentException("The download redirect is missing its destination")
          currentUrl = URL(currentUrl, location)
          return@repeat
        }
        if (status == HttpURLConnection.HTTP_FORBIDDEN) {
          throw IllegalStateException("This file server denied access (403). Try another copy or open this issue in your browser.")
        }
        if (status != HttpURLConnection.HTTP_PARTIAL) {
          throw IllegalArgumentException("This download host does not support reading before the file finishes")
        }
        val contentRange = connection.getHeaderField("Content-Range") ?: throw IllegalArgumentException("The download host returned an invalid byte range")
        val match = Regex("bytes\\s+(\\d+)-(\\d+)/(\\d+)", RegexOption.IGNORE_CASE).matchEntire(contentRange.trim())
          ?: throw IllegalArgumentException("The download host did not report the archive size")
        val responseStart = match.groupValues[1].toLongOrNull()
        val responseEnd = match.groupValues[2].toLongOrNull()
        val totalSize = match.groupValues[3].toLongOrNull() ?: throw IllegalArgumentException("The archive size is invalid")
        if (responseStart != start || responseEnd != end || totalSize <= end) {
          throw IllegalArgumentException("The download host returned the wrong byte range")
        }
        val expected = end - start + 1
        val bytes = connection.inputStream.use { readExactRange(it, expected) }
        return RangeResponse(currentUrl.toString(), totalSize, bytes)
      } finally {
        connection.disconnect()
      }
    }
    throw IllegalArgumentException("The download link could not be resolved")
  }

  private fun requireWifiConnection() {
    val manager = requireContext().getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val network = manager.activeNetwork
      ?: throw IllegalStateException("Wi-Fi-only is enabled. Connect to Wi-Fi to read this comic.")
    val capabilities = manager.getNetworkCapabilities(network)
      ?: throw IllegalStateException("Wi-Fi-only is enabled. Connect to Wi-Fi to read this comic.")
    if (!capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) &&
      !capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)) {
      throw IllegalStateException("Wi-Fi-only is enabled. Connect to Wi-Fi to read this comic.")
    }
  }

  private fun readExactRange(input: InputStream, expected: Long): ByteArray {
    if (expected > Int.MAX_VALUE) throw IllegalArgumentException("Remote range is too large")
    val result = ByteArray(expected.toInt())
    var offset = 0
    while (offset < result.size) {
      val count = input.read(result, offset, result.size - offset)
      if (count < 0) break
      if (count == 0) continue
      offset += count
    }
    if (offset != result.size) throw IllegalArgumentException("The download host returned an incomplete byte range")
    return result
  }

  private fun littleUShort(bytes: ByteArray, offset: Int): Int {
    if (offset < 0 || offset + 2 > bytes.size) throw IllegalArgumentException("The CBZ directory is truncated")
    return (bytes[offset].toInt() and 0xff) or ((bytes[offset + 1].toInt() and 0xff) shl 8)
  }

  private fun littleUInt(bytes: ByteArray, offset: Int): Long {
    if (offset < 0 || offset + 4 > bytes.size) throw IllegalArgumentException("The CBZ directory is truncated")
    return (bytes[offset].toLong() and 0xff) or
      ((bytes[offset + 1].toLong() and 0xff) shl 8) or
      ((bytes[offset + 2].toLong() and 0xff) shl 16) or
      ((bytes[offset + 3].toLong() and 0xff) shl 24)
  }

  private fun validateArchivePath(name: String) {
    if (name.startsWith('/') || Regex("^[A-Za-z]:").containsMatchIn(name) || name.split('/').any { it == ".." }) {
      throw IllegalArgumentException("Archive contains an unsafe path")
    }
  }

  private fun naturalCompare(left: String, right: String): Int {
    val chunks = Regex("(\\d+|\\D+)")
    val a = chunks.findAll(left.lowercase(Locale.US)).map { it.value }.toList()
    val b = chunks.findAll(right.lowercase(Locale.US)).map { it.value }.toList()
    for (index in 0 until minOf(a.size, b.size)) {
      val ai = a[index]
      val bi = b[index]
      val result = if (ai.all(Char::isDigit) && bi.all(Char::isDigit)) {
        ai.trimStart('0').length.compareTo(bi.trimStart('0').length).takeIf { it != 0 }
          ?: ai.toBigIntegerOrNull()?.compareTo(bi.toBigIntegerOrNull() ?: java.math.BigInteger.ZERO) ?: ai.compareTo(bi)
      } else ai.compareTo(bi)
      if (result != 0) return result
    }
    return a.size.compareTo(b.size)
  }

  private fun naturalSort(files: List<File>): List<File> {
    val chunks = Regex("(\\d+|\\D+)")
    return files.sortedWith { left, right ->
      val a = chunks.findAll(left.name.lowercase(Locale.US)).map { it.value }.toList()
      val b = chunks.findAll(right.name.lowercase(Locale.US)).map { it.value }.toList()
      for (index in 0 until minOf(a.size, b.size)) {
        val ai = a[index]
        val bi = b[index]
        val result = if (ai.all(Char::isDigit) && bi.all(Char::isDigit)) {
          ai.toLong().compareTo(bi.toLong())
        } else ai.compareTo(bi)
        if (result != 0) return@sortedWith result
      }
      a.size.compareTo(b.size)
    }
  }
}
