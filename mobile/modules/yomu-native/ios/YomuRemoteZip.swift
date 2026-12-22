import Foundation
import zlib

enum YomuRemoteZip {
    typealias Entry = YomuZipCore.Entry
    typealias Index = YomuZipCore.Index
    static let u16 = YomuZipCore.u16
    static let u32 = YomuZipCore.u32
    static let directory = YomuZipCore.directory
    static let unpack = YomuZipCore.unpack
    static func contentRange(_ response: HTTPURLResponse, data: Data) throws -> (UInt64, UInt64, UInt64) {
        let value = response.value(forHTTPHeaderField: "Content-Range") ?? ""
        let parts = value.replacingOccurrences(of: "bytes ", with: "").split(whereSeparator: { $0 == "-" || $0 == "/" })
        guard response.statusCode == 206, parts.count == 3, let start = UInt64(parts[0]), let end = UInt64(parts[1]), let total = UInt64(parts[2]), end >= start, end < total, end - start + 1 == data.count else { throw YomuFiles.error("The host returned an invalid page range.") }
        return (start, end, total)
    }
    static func range(_ source: String, start: UInt64, end: UInt64, total: UInt64, wifi: Bool) async throws -> Data {
        guard end >= start, end < total, end - start + 1 <= YomuFiles.maxPage else { throw YomuFiles.error("Invalid comic page range.") }
        let (data, response) = try await YomuNetwork.request(source, range: "bytes=\(start)-\(end)", wifiOnly: wifi, max: Int(end - start + 1))
        let (receivedStart, receivedEnd, receivedTotal) = try contentRange(response, data: data)
        guard receivedStart == start, receivedEnd == end, receivedTotal == total else { throw YomuFiles.error("The remote comic changed. Reopen this copy.") }
        return data
    }
    static func inspect(_ source: String, id: String, wifi: Bool) async throws -> Index {
        let (tail, response) = try await YomuNetwork.request(source, range: "bytes=-65557", wifiOnly: wifi, max: 65557)
        let (tailStart, _, total) = try contentRange(response, data: tail)
        var eocd: Int?
        if tail.count >= 22 {
            for offset in stride(from: tail.count - 22, through: 0, by: -1) {
                if try u32(tail, offset) == 0x06054b50, offset + 22 + Int(try u16(tail, offset + 20)) == tail.count { eocd = offset; break }
            }
        }
        guard let end = eocd else { throw YomuFiles.error("This is not a streamable CBZ. Download it completely first.") }
        let count = Int(try u16(tail, end + 10)), length = UInt64(try u32(tail, end + 12)), offset = UInt64(try u32(tail, end + 16))
        guard try u16(tail, end + 4) == 0, try u16(tail, end + 6) == 0, Int(try u16(tail, end + 8)) == count,
              length > 0, length <= 32 * 1024 * 1024, offset != UInt64(UInt32.max), offset + length <= total else { throw YomuFiles.error("ZIP64 or multipart comics need the complete-download reader.") }
        let bytes: Data
        if offset >= tailStart, offset + length <= tailStart + UInt64(tail.count) { bytes = tail.subdata(in: Int(offset - tailStart)..<Int(offset - tailStart + length)) }
        else { bytes = try await range(source, start: offset, end: offset + length - 1, total: total, wifi: wifi) }
        let index = Index(source: source, total: total, entries: try directory(bytes, count: count, total: total))
        let folder = try YomuFiles.root("streams/\(YomuFiles.safeID(id))")
        let marker = folder.appendingPathComponent("index.json")
        if let old = try? JSONDecoder().decode(Index.self, from: Data(contentsOf: marker)), old.source != source || old.total != total || old.entries.map(\.crc) != index.entries.map(\.crc) {
            try YomuFiles.remove(folder); try YomuFiles.manager.createDirectory(at: folder, withIntermediateDirectories: true)
        }
        try JSONEncoder().encode(index).write(to: marker, options: .atomic)
        return index
    }
    static func page(_ source: String, id: String, page: Int, wifi: Bool) async throws -> String {
        let folder = try YomuFiles.root("streams/\(YomuFiles.safeID(id))")
        let saved = try? JSONDecoder().decode(Index.self, from: Data(contentsOf: folder.appendingPathComponent("index.json")))
        let index: Index
        if let saved, saved.source == source { index = saved } else { index = try await inspect(source, id: id, wifi: wifi) }
        guard page >= 0, page < index.entries.count else { throw YomuFiles.error("Invalid page number.") }
        let entry = index.entries[page], destination = folder.appendingPathComponent(String(format: "%05d.%@", page, URL(fileURLWithPath: index.entries[page].name).pathExtension))
        if YomuFiles.manager.fileExists(atPath: destination.path), (try? YomuFiles.validateImage(destination)) != nil { return destination.absoluteString }
        let header = try await range(source, start: entry.offset, end: entry.offset + 29, total: index.total, wifi: wifi)
        guard try u32(header, 0) == 0x04034b50 else { throw YomuFiles.error("Damaged local ZIP page header.") }
        let start = entry.offset + 30 + UInt64(try u16(header, 26)) + UInt64(try u16(header, 28))
        let compressed = try await range(source, start: start, end: start + entry.packed - 1, total: index.total, wifi: wifi)
        let output = try unpack(compressed, entry: entry)
        try output.write(to: destination, options: .atomic)
        do { try YomuFiles.validateImage(destination) } catch { try? YomuFiles.remove(destination); throw error }
        return destination.absoluteString
    }
    static func clear(_ id: String) throws { try YomuFiles.remove(YomuFiles.root("streams").appendingPathComponent(YomuFiles.safeID(id))) }
}
