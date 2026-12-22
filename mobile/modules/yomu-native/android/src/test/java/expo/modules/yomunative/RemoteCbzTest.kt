package expo.modules.yomunative

import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okio.Buffer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.util.zip.CRC32
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

class RemoteCbzTest {
  private lateinit var server: MockWebServer
  private lateinit var cbz: ByteArray
  private val module = YomuNativeModule()

  @Before
  fun setUp() {
    cbz = zipOf(
      "pages/page10.jpg" to byteArrayOf(10, 11, 12),
      "cover.jpg" to byteArrayOf(1, 2, 3),
      "pages/page2.png" to byteArrayOf(4, 5, 6),
      "ComicInfo.xml" to "metadata".toByteArray(),
    )
    server = serverFor(cbz)
  }

  @After
  fun tearDown() {
    server.shutdown()
  }

  @Test
  fun followsRedirectsAndNaturallyOrdersRemotePages() {
    val index = module.inspectRemoteCbz(server.url("/redirect").toString())
    assertEquals(3, index.entries.size)
    assertEquals(listOf("cover.jpg", "pages/page2.png", "pages/page10.jpg"), index.entries.map { it.name })
    assertTrue(index.resolvedUrl.endsWith("/comic.cbz"))
  }

  @Test
  fun probeFollowsRedirectAndChecksFileResponseWithoutDownloadingArchive() {
    val result = module.probeDownload(server.url("/redirect").toString())
    assertTrue(result.resolvedUrl.endsWith("/comic.cbz"))
    assertTrue(result.rangeSupported)
  }

  @Test
  fun probeAcceptsAnyFileFormatIncludingExtensionlessAndHtmlAttachments() {
    val files = listOf(
      "book.pdf" to "application/pdf",
      "book.epub" to "application/epub+zip",
      "book.7z" to "application/x-7z-compressed",
      "book.part02.rar" to "application/vnd.rar",
      "book.unrecognized" to "application/x-custom",
      "metadata.json" to "application/json",
      "book.html" to "text/html",
    )
    val fileServer = MockWebServer()
    fileServer.start()
    try {
      for ((name, mime) in files) {
        fileServer.enqueue(MockResponse().setResponseCode(200)
          .addHeader("Content-Type", mime)
          .addHeader("Content-Disposition", "attachment; filename=\"$name\"")
          .setBody("any bytes"))
        val result = module.probeDownload(fileServer.url("/file?id=123").toString())
        assertEquals(name, result.suggestedFileName)
        assertEquals(mime, result.mimeType)
        assertEquals(false, result.rangeSupported)
      }
    } finally {
      fileServer.shutdown()
    }
  }

  @Test
  fun probeExplainsForbiddenAndRejectsWebPages() {
    val forbidden = runCatching { module.probeDownload(server.url("/forbidden.cbz").toString()) }.exceptionOrNull()
    assertTrue(forbidden?.message?.contains("403") == true)
    val html = runCatching { module.probeDownload(server.url("/not-a-comic.cbz").toString()) }.exceptionOrNull()
    assertTrue(html?.message?.contains("web page") == true)
  }

  @Test
  fun probeReturnsChallengeHostForBrowserAuthentication() {
    val result = module.probeDownload(server.url("/challenge-redirect").toString())
    assertTrue(result.challengeRequired)
    assertTrue(result.resolvedUrl.endsWith("/cloudflare"))
  }

  @Test
  fun fetchesAndInflatesOnlyTheRequestedPage() {
    val index = module.inspectRemoteCbz(server.url("/comic.cbz").toString())
    val output = ByteArrayOutputStream()
    val written = module.writeRemotePage(index, 1, output)
    assertEquals(3L, written)
    assertTrue(output.toByteArray().contentEquals(byteArrayOf(4, 5, 6)))
  }

  @Test
  fun fetchesStoredPagesWithoutInflation() {
    val index = module.inspectRemoteCbz(server.url("/comic.cbz").toString())
    val output = ByteArrayOutputStream()
    val written = module.writeRemotePage(index, 0, output)
    assertEquals(3L, written)
    assertTrue(output.toByteArray().contentEquals(byteArrayOf(1, 2, 3)))
  }

  @Test
  fun rejectsServersWithoutByteRanges() {
    val error = runCatching { module.inspectRemoteCbz(server.url("/no-ranges.cbz").toString()) }.exceptionOrNull()
    assertTrue(error is IllegalArgumentException)
    assertTrue(error?.message?.contains("does not support") == true)
  }

  @Test
  fun rejectsAHostThatReturnsTheWrongRange() {
    val error = runCatching { module.inspectRemoteCbz(server.url("/wrong-range.cbz").toString()) }.exceptionOrNull()
    assertTrue(error is IllegalArgumentException)
    assertTrue(error?.message?.contains("wrong byte range") == true)
  }

  @Test
  fun rejectsUnsafeArchivePaths() {
    val temporary = serverFor(zipOf("../escape.jpg" to byteArrayOf(1, 2, 3)))
    val error = try {
      runCatching { module.inspectRemoteCbz(temporary.url("/comic.cbz").toString()) }.exceptionOrNull()
    } finally {
      temporary.shutdown()
    }
    assertTrue(error is IllegalArgumentException)
    assertTrue(error?.message?.contains("unsafe path") == true)
  }

  @Test
  fun liveDirectLinkCanInspectAndReadFirstPageWhenProvided() {
    val url = System.getenv("YOMU_LIVE_CBZ_URL")
    assumeTrue("Set YOMU_LIVE_CBZ_URL to run the live source check", !url.isNullOrBlank())
    val index = module.inspectRemoteCbz(url!!)
    assertTrue(index.entries.isNotEmpty())
    val output = ByteArrayOutputStream()
    val written = module.writeRemotePage(index, 0, output)
    assertTrue(written > 0)
    assertEquals(written.toInt(), output.size())
  }

  private fun zipOf(vararg entries: Pair<String, ByteArray>): ByteArray = ByteArrayOutputStream().use { output ->
    ZipOutputStream(output).use { zip ->
      entries.forEach { (name, content) ->
        val entry = ZipEntry(name)
        if (name == "cover.jpg") {
          entry.method = ZipEntry.STORED
          entry.size = content.size.toLong()
          entry.compressedSize = content.size.toLong()
          entry.crc = CRC32().apply { update(content) }.value
        }
        zip.putNextEntry(entry)
        zip.write(content)
        zip.closeEntry()
      }
    }
    output.toByteArray()
  }

  private fun serverFor(bytes: ByteArray): MockWebServer = MockWebServer().apply {
    dispatcher = object : Dispatcher() {
      override fun dispatch(request: RecordedRequest): MockResponse {
        if (request.path == "/redirect") return MockResponse().setResponseCode(302).addHeader("Location", "/comic.cbz")
        if (request.path == "/challenge-redirect") return MockResponse().setResponseCode(302).addHeader("Location", "/cloudflare")
        if (request.path == "/forbidden.cbz") return MockResponse().setResponseCode(403)
        if (request.path == "/cloudflare") return MockResponse().setResponseCode(403)
          .addHeader("cf-mitigated", "challenge")
        if (request.path == "/not-a-comic.cbz") return MockResponse().setResponseCode(200)
          .addHeader("Content-Type", "text/html")
          .setBody("<html>Not a comic</html>")
        if (request.path == "/no-ranges.cbz") return MockResponse().setResponseCode(200).setBody(Buffer().write(bytes))
        if (request.path == "/wrong-range.cbz") return MockResponse()
          .setResponseCode(206)
          .addHeader("Content-Range", "bytes 1-1/${bytes.size}")
          .setBody(Buffer().write(byteArrayOf(bytes[1])))
        val match = Regex("bytes=(\\d+)-(\\d+)").matchEntire(request.getHeader("Range") ?: "")
          ?: return MockResponse().setResponseCode(416)
        val start = match.groupValues[1].toInt()
        val end = minOf(match.groupValues[2].toInt(), bytes.lastIndex)
        val body = bytes.copyOfRange(start, end + 1)
        return MockResponse()
          .setResponseCode(206)
          .addHeader("Content-Range", "bytes $start-$end/${bytes.size}")
          .addHeader("Accept-Ranges", "bytes")
          .setBody(Buffer().write(body))
      }
    }
    start()
  }
}
