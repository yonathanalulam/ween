import ExpoModulesCore
import Foundation

public class YomuNativeModule: Module {
    public func definition() -> ModuleDefinition {
        Name("YomuNative")
        OnCreate { YomuDownloads.shared.restore() }
        AsyncFunction("probeDownload") { (url: String) async throws -> [String: Any] in try await YomuNetwork.probe(url) }
        // iOS WebView's onFileDownload event performs this interception. Its
        // Android counterpart needs an explicit DownloadListener installation.
        AsyncFunction("captureBrowserDownloads") { (_: Int) in }
        AsyncFunction("hasChallengeClearance") { (value: String) async throws -> Bool in
            let url = try YomuNetwork.publicURL(value)
            return await YomuNetwork.syncCookies(url).contains { $0.name == "cf_clearance" }
        }
        AsyncFunction("enqueueDownload") { (url: String, name: String, wifi: Bool) async throws -> [String: Any] in try await YomuDownloads.shared.enqueue(url, name, wifi) }
        AsyncFunction("queryDownload") { (id: String) async -> [String: Any] in await YomuDownloads.shared.query(id) }
        AsyncFunction("cancelDownload") { (id: String) async throws in try await YomuDownloads.shared.cancel(id) }
        AsyncFunction("inspectArchive") { (uri: String, password: String?) throws -> [String: Any] in try YomuArchives.inspect(uri, password) }.runOnQueue(YomuArchives.queue)
        AsyncFunction("prepareArchive") { (uri: String, id: String, password: String?) throws -> [String] in try YomuArchives.prepare(uri, id, password) }.runOnQueue(YomuArchives.queue)
        AsyncFunction("clearArchiveCache") { (id: String) throws in try YomuArchives.clear(id) }.runOnQueue(YomuArchives.queue)
        AsyncFunction("preparePanels") { (uri: String, key: String) throws -> [String] in try YomuPanels.prepare(uri, key: key) }.runOnQueue(YomuArchives.queue)
        AsyncFunction("inspectRemoteCbz") { (source: String, id: String, wifi: Bool) async throws -> [String: Any] in
            let index = try await YomuRemoteZip.inspect(source, id: id, wifi: wifi)
            return ["pageCount": index.entries.count, "format": "cbz", "rangeSupported": true]
        }
        AsyncFunction("prepareRemotePage") { (source: String, id: String, page: Int, wifi: Bool) async throws -> String in try await YomuRemoteZip.page(source, id: id, page: page, wifi: wifi) }
        AsyncFunction("clearRemoteCache") { (id: String) throws in try YomuRemoteZip.clear(id) }.runOnQueue(YomuArchives.queue)
    }
}
