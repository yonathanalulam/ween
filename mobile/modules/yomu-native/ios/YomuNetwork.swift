import Foundation
import WebKit
import Darwin

enum YomuNetwork {
    static let agent = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
    static func publicURL(_ value: String) throws -> URL {
        guard var parts = URLComponents(string: value), ["http", "https"].contains(parts.scheme?.lowercased() ?? ""), parts.user == nil, parts.password == nil,
              let host = parts.host, !host.isEmpty, parts.port == nil || parts.port == 443 || parts.port == 80 else { throw YomuFiles.error("Unsupported download address.") }
        if parts.scheme == "http" { parts.scheme = "https"; if parts.port == 80 { parts.port = nil } }
        var addresses: UnsafeMutablePointer<addrinfo>?
        guard getaddrinfo(host.trimmingCharacters(in: CharacterSet(charactersIn: "[]")), nil, nil, &addresses) == 0, let first = addresses else { throw YomuFiles.error("Could not resolve this file host.") }
        defer { freeaddrinfo(addresses) }
        func privateV4(_ value: UInt32) -> Bool {
            let a = value >> 24, b = (value >> 16) & 255
            return a == 0 || a == 10 || a == 127 || a >= 224 || (a == 169 && b == 254) || (a == 172 && (16...31).contains(b)) || (a == 192 && b == 168) || (a == 100 && (64...127).contains(b)) || (a == 198 && (18...19).contains(b))
        }
        var current: UnsafeMutablePointer<addrinfo>? = first
        while let entry = current {
            if entry.pointee.ai_family == AF_INET {
                let address = UnsafeRawPointer(entry.pointee.ai_addr).assumingMemoryBound(to: sockaddr_in.self).pointee
                if privateV4(UInt32(bigEndian: address.sin_addr.s_addr)) { throw YomuFiles.error("Private network destinations are not allowed.") }
            } else if entry.pointee.ai_family == AF_INET6 {
                let address = UnsafeRawPointer(entry.pointee.ai_addr).assumingMemoryBound(to: sockaddr_in6.self).pointee
                var bytes = address.sin6_addr
                let raw = withUnsafeBytes(of: &bytes) { Array($0) }
                let unspecifiedOrLoopback = raw.prefix(15).allSatisfy { $0 == 0 } && raw[15] <= 1
                let mapped = raw.prefix(10).allSatisfy { $0 == 0 } && raw[10] == 255 && raw[11] == 255
                let mappedValue = UInt32(raw[12]) << 24 | UInt32(raw[13]) << 16 | UInt32(raw[14]) << 8 | UInt32(raw[15])
                if unspecifiedOrLoopback || raw[0] & 0xfe == 0xfc || (raw[0] == 0xfe && raw[1] & 0xc0 == 0x80) || raw[0] == 0xff || (mapped && privateV4(mappedValue)) { throw YomuFiles.error("Private network destinations are not allowed.") }
            }
            current = entry.pointee.ai_next
        }
        guard let url = parts.url else { throw YomuFiles.error("Invalid download address.") }
        return url
    }
    static func syncCookies(_ url: URL) async -> [HTTPCookie] {
        await withCheckedContinuation { continuation in
            DispatchQueue.main.async {
                WKWebsiteDataStore.default().httpCookieStore.getAllCookies { cookies in
                    let host = url.host?.lowercased() ?? ""
                    let selected = cookies.filter { cookie in
                        let domain = cookie.domain.lowercased().trimmingCharacters(in: CharacterSet(charactersIn: "."))
                        return host == domain || host.hasSuffix("." + domain)
                    }
                    for cookie in selected { HTTPCookieStorage.shared.setCookie(cookie) }
                    continuation.resume(returning: selected)
                }
            }
        }
    }
    static func request(_ value: String, range: String? = nil, wifiOnly: Bool = false, max: Int, headersOnly: Bool = false) async throws -> (Data, HTTPURLResponse) {
        let url = try publicURL(value); _ = await syncCookies(url)
        var request = URLRequest(url: url); request.timeoutInterval = 45
        request.setValue(agent, forHTTPHeaderField: "User-Agent"); request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
        if let range { request.setValue(range, forHTTPHeaderField: "Range") }
        return try await withCheckedThrowingContinuation { continuation in
            let receiver = Receiver(max: max, headersOnly: headersOnly, continuation: continuation)
            let config = URLSessionConfiguration.ephemeral
            config.allowsCellularAccess = !wifiOnly; config.allowsExpensiveNetworkAccess = !wifiOnly
            config.httpCookieStorage = .shared; config.waitsForConnectivity = true
            let session = URLSession(configuration: config, delegate: receiver, delegateQueue: nil)
            receiver.session = session; session.dataTask(with: request).resume()
        }
    }
    static func probe(_ value: String) async throws -> [String: Any] {
        let (_, response) = try await request(value, range: "bytes=0-0", max: 1024, headersOnly: true)
        if response.statusCode == 403, response.value(forHTTPHeaderField: "cf-mitigated")?.lowercased() == "challenge" {
            return ["resolvedUrl": response.url!.absoluteString, "rangeSupported": false, "challengeRequired": true]
        }
        guard [200, 206].contains(response.statusCode) else { throw YomuFiles.error("The file host returned HTTP \(response.statusCode). Try another copy.") }
        let mime = response.mimeType?.lowercased() ?? ""
        if (mime.contains("text/html") || mime.contains("application/xhtml")), !(response.value(forHTTPHeaderField: "Content-Disposition") ?? "").lowercased().hasPrefix("attachment") { throw YomuFiles.error("This link is a web page. Open the host and use its download button.") }
        return ["resolvedUrl": response.url!.absoluteString, "rangeSupported": response.statusCode == 206, "challengeRequired": false, "suggestedFileName": response.suggestedFilename ?? "comic.download", "mimeType": mime]
    }
    private final class Receiver: NSObject, URLSessionDataDelegate {
        let maximum: Int; let headersOnly: Bool
        var continuation: CheckedContinuation<(Data, HTTPURLResponse), Error>?
        var session: URLSession?; var response: HTTPURLResponse?; var data = Data(); var redirects = 0
        init(max: Int, headersOnly: Bool, continuation: CheckedContinuation<(Data, HTTPURLResponse), Error>) { maximum = max; self.headersOnly = headersOnly; self.continuation = continuation }
        func finish(_ result: Result<(Data, HTTPURLResponse), Error>) {
            guard let continuation else { return }; self.continuation = nil
            continuation.resume(with: result); session?.invalidateAndCancel()
        }
        func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
            guard let response = response as? HTTPURLResponse else { finish(.failure(YomuFiles.error("Invalid file response."))); completionHandler(.cancel); return }
            self.response = response
            if headersOnly { finish(.success((Data(), response))); completionHandler(.cancel); return }
            guard response.statusCode == 206, response.expectedContentLength <= maximum else { finish(.failure(YomuFiles.error("This host cannot stream the comic. Download the complete copy first."))); completionHandler(.cancel); return }
            completionHandler(.allow)
        }
        func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
            guard self.data.count + data.count <= maximum else { finish(.failure(YomuFiles.error("The requested page exceeds the safe reading limit."))); return }
            self.data.append(data)
        }
        func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
            if let error { finish(.failure(error)) }
            else if let response { finish(.success((data, response))) }
            else { finish(.failure(YomuFiles.error("No response from the comic host."))) }
        }
        func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
            do {
                redirects += 1; guard redirects <= 6, let url = request.url else { throw YomuFiles.error("Too many download redirects.") }
                var next = request; next.url = try YomuNetwork.publicURL(url.absoluteString)
                next.setValue(nil, forHTTPHeaderField: "Cookie")
                completionHandler(next)
            } catch { finish(.failure(error)); completionHandler(nil) }
        }
    }
}
