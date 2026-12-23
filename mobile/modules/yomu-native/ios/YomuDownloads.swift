import Foundation
import UIKit
import UserNotifications

public final class YomuDownloads: NSObject, URLSessionDownloadDelegate {
    public static let shared = YomuDownloads()
    private struct Job: Codable {
        let id: String; var destination: String; let session: String
        var state: String; var downloaded: Int64 = 0; var total: Int64 = 0; var error: String?
    }
    private let lock = NSRecursiveLock()
    private var jobs: [String: Job] = [:], sessions: [String: URLSession] = [:]
    private var handlers: [String: () -> Void] = [:], finished = Set<String>()
    private var lastPersist = Date.distantPast
    private var missingSince: [String: Date] = [:]
    private override init() {
        super.init()
        if let url = try? YomuFiles.root("downloads").appendingPathComponent("jobs.json"), let data = try? Data(contentsOf: url), let saved = try? JSONDecoder().decode([String: Job].self, from: data) {
            jobs = saved.mapValues { record in
                var restored = record
                if let destination = try? YomuFiles.local(record.destination) { restored.destination = destination.absoluteString }
                return restored
            }
        }
    }
    public static func owns(_ identifier: String) -> Bool { identifier.hasPrefix("com.ween.reader.transfers.") }
    public func restore() { _ = session(false); _ = session(true) }
    public func handleEvents(_ identifier: String, completion: @escaping () -> Void) {
        lock.lock(); defer { lock.unlock() }
        if finished.remove(identifier) != nil { DispatchQueue.main.async(execute: completion) }
        else { handlers[identifier] = completion; _ = session(identifier.hasSuffix("wifi")) }
    }
    private func session(_ wifiOnly: Bool) -> URLSession {
        lock.lock(); defer { lock.unlock() }
        let id = "com.ween.reader.transfers." + (wifiOnly ? "wifi" : "any")
        if let existing = sessions[id] { return existing }
        let config = URLSessionConfiguration.background(withIdentifier: id)
        config.sessionSendsLaunchEvents = true; config.isDiscretionary = false; config.waitsForConnectivity = true
        config.allowsCellularAccess = !wifiOnly; config.allowsExpensiveNetworkAccess = !wifiOnly
        config.httpMaximumConnectionsPerHost = 2; config.httpCookieStorage = .shared
        let queue = OperationQueue(); queue.maxConcurrentOperationCount = 1
        let session = URLSession(configuration: config, delegate: self, delegateQueue: queue)
        sessions[id] = session; return session
    }
    private func persist() throws {
        let url = try YomuFiles.root("downloads").appendingPathComponent("jobs.json")
        try JSONEncoder().encode(jobs).write(to: url, options: .atomic); lastPersist = Date()
    }
    func enqueue(_ raw: String, _ filename: String, _ wifiOnly: Bool) async throws -> [String: Any] {
        let url = try YomuNetwork.publicURL(raw); _ = await YomuNetwork.syncCookies(url)
        let notifications = UNUserNotificationCenter.current()
        if await notifications.notificationSettings().authorizationStatus == .notDetermined {
            _ = try? await notifications.requestAuthorization(options: [.alert, .sound])
        }
        let id = UUID().uuidString
        let safeName = String(filename.replacingOccurrences(of: "[^A-Za-z0-9._-]", with: "-", options: .regularExpression).prefix(140))
        let destination = try YomuFiles.root("downloads/archives").appendingPathComponent("\(id)-\(safeName)")
        var request = URLRequest(url: url); request.setValue(YomuNetwork.agent, forHTTPHeaderField: "User-Agent"); request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
        let transfer = session(wifiOnly), task = transfer.downloadTask(with: request); task.taskDescription = id
        lock.lock(); defer { lock.unlock() }
        jobs[id] = Job(id: id, destination: destination.absoluteString, session: transfer.configuration.identifier!, state: "queued")
        do { try persist(); finished.remove(transfer.configuration.identifier!); task.resume() }
        catch { jobs.removeValue(forKey: id); task.cancel(); throw error }
        return ["id": id, "destinationUri": destination.absoluteString]
    }
    func query(_ id: String) async -> [String: Any] {
        lock.lock(); let job = jobs[id]; lock.unlock()
        guard let job else { return ["id": id, "state": "cancelled", "bytesDownloaded": 0] }
        var result: [String: Any] = ["id": id, "state": job.state, "bytesDownloaded": job.downloaded, "totalBytes": job.total, "destinationUri": job.destination]
        if job.state != "cancelled", let destination = URL(string: job.destination), YomuFiles.manager.fileExists(atPath: destination.path) {
            result["state"] = "completed"; return result
        }
        if let error = job.error { result["error"] = error }
        // Reattach to OS-owned tasks after an ordinary process restart.
        if ["running", "queued"].contains(job.state) {
            let tasks = await session(job.session.hasSuffix("wifi")).allTasks
            if let task = tasks.first(where: { $0.taskDescription == id }) {
                lock.lock(); missingSince.removeValue(forKey: id); lock.unlock()
                result["bytesDownloaded"] = max(job.downloaded, task.countOfBytesReceived)
                if task.countOfBytesExpectedToReceive > 0 { result["totalBytes"] = task.countOfBytesExpectedToReceive }
            } else {
                lock.lock(); let latest = jobs[id]; lock.unlock()
                if let latest, latest.state != job.state { return await query(id) }
                lock.lock(); let missing = missingSince[id] ?? Date(); missingSince[id] = missing; lock.unlock()
                // Completed task callbacks can still be queued when the OS task
                // disappears. Do not turn that short handoff into a failed job.
                if Date().timeIntervalSince(missing) < 5 { return result }
                if let url = URL(string: job.destination), YomuFiles.manager.fileExists(atPath: url.path) { result["state"] = "completed" }
                else { result["state"] = "failed"; result["error"] = "iOS interrupted this transfer. Retry from Downloads." }
            }
        }
        return result
    }
    func cancel(_ id: String) async throws {
        lock.lock(); let record = jobs[id]; lock.unlock()
        guard let record else { return }
        for task in await session(record.session.hasSuffix("wifi")).allTasks where task.taskDescription == id { task.cancel() }
        lock.lock(); defer { lock.unlock() }
        jobs[id]?.state = "cancelled"; try persist()
        if let destination = URL(string: record.destination) { try YomuFiles.remove(destination) }
    }
    public func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData bytesWritten: Int64, totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64) {
        guard let id = downloadTask.taskDescription else { return }
        lock.lock(); defer { lock.unlock() }
        guard jobs[id]?.state != "cancelled" else { return }
        jobs[id]?.state = "running"; jobs[id]?.downloaded = totalBytesWritten; jobs[id]?.total = max(0, totalBytesExpectedToWrite)
        if Date().timeIntervalSince(lastPersist) > 0.8 { try? persist() }
    }
    public func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        guard let id = downloadTask.taskDescription else { return }
        lock.lock(); defer { lock.unlock() }
        guard let record = jobs[id], record.state != "cancelled", let destination = URL(string: record.destination) else { return }
        do {
            guard let response = downloadTask.response as? HTTPURLResponse, (200...299).contains(response.statusCode) else { throw YomuFiles.error("The file server denied this download. Try another copy.") }
            let type = response.mimeType?.lowercased() ?? ""
            let attachment = (response.value(forHTTPHeaderField: "Content-Disposition") ?? "").lowercased().hasPrefix("attachment")
            guard attachment || (!type.contains("text/html") && !type.contains("application/xhtml")) else { throw YomuFiles.error("The host returned a web page instead of a comic.") }
            try YomuFiles.remove(destination); try YomuFiles.manager.moveItem(at: location, to: destination)
            let size = try destination.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
            jobs[id]?.state = "completed"; jobs[id]?.downloaded = Int64(size); jobs[id]?.total = Int64(size); jobs[id]?.error = nil
            try persist()
            let notice = UNMutableNotificationContent(); notice.title = "Comic saved"; notice.body = destination.lastPathComponent; notice.sound = .default
            UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: id, content: notice, trigger: nil))
        } catch { jobs[id]?.state = "failed"; jobs[id]?.error = error.localizedDescription; try? persist() }
    }
    public func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let error, let id = task.taskDescription else { return }
        lock.lock(); defer { lock.unlock() }
        if jobs[id]?.state != "cancelled" { jobs[id]?.state = "failed"; jobs[id]?.error = error.localizedDescription; try? persist() }
    }
    public func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        do { var next = request; next.url = try YomuNetwork.publicURL(request.url!.absoluteString); next.setValue(nil, forHTTPHeaderField: "Cookie"); completionHandler(next) }
        catch { completionHandler(nil); task.cancel() }
    }
    public func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        guard let id = session.configuration.identifier else { return }
        lock.lock(); let handler = handlers.removeValue(forKey: id); if handler == nil { finished.insert(id) }; lock.unlock()
        if let handler { DispatchQueue.main.async(execute: handler) }
    }
}
