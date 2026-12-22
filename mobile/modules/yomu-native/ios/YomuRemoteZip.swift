import Foundation
import zlib

enum YomuRemoteZip {
    struct Entry: Codable { let name: String; let method: Int; let crc: UInt32; let packed: UInt64; let size: UInt64; let offset: UInt64 }
    struct Index: Codable { let source: String; let total: UInt64; let entries: [Entry] }
    static func u16(_ data: Data, _ offset: Int) throws -> UInt16 {
        guard offset >= 0, offset + 2 <= data.count else { throw YomuFiles.error("Truncated ZIP data.") }
        return UInt16(data[offset]) | UInt16(data[offset + 1]) << 8
    }
    static func u32(_ data: Data, _ offset: Int) throws -> UInt32 {
        guard offset >= 0, offset + 4 <= data.count else { throw YomuFiles.error("Truncated ZIP data.") }
        return UInt32(data[offset]) | UInt32(data[offset + 1]) << 8 | UInt32(data[offset + 2]) << 16 | UInt32(data[offset + 3]) << 24
    }
    static func directory(_ data: Data, count: Int, total: UInt64) throws -> [Entry] {
        guard count <= 4000 else { throw YomuFiles.error("Too many archive entries.") }
        var entries: [Entry] = [], offset = 0; var expanded: UInt64 = 0
        for _ in 0..<count {
            guard try u32(data, offset) == 0x02014b50, offset + 46 <= data.count else { throw YomuFiles.error("Damaged ZIP directory.") }
            let flags = try u16(data, offset + 8), method = try u16(data, offset + 10), crc = try u32(data, offset + 16)
            let packed = UInt64(try u32(data, offset + 20)), size = UInt64(try u32(data, offset + 24)), local = UInt64(try u32(data, offset + 42))
            let nameSize = Int(try u16(data, offset + 28)), extra = Int(try u16(data, offset + 30)), comment = Int(try u16(data, offset + 32))
            let end = offset + 46 + nameSize + extra + comment
            guard end <= data.count else { throw YomuFiles.error("Truncated ZIP entry.") }
            let bytes = data.subdata(in: offset + 46..<offset + 46 + nameSize)
            guard let name = String(data: bytes, encoding: .utf8) ?? String(data: bytes, encoding: .isoLatin1) else { throw YomuFiles.error("Unsupported file name.") }
            try YomuFiles.checkPath(name); offset = end
            if !YomuFiles.isImage(name) || name.hasPrefix("__MACOSX/") { continue }
            guard flags & 1 == 0, [0, 8].contains(method), size > 0, size <= YomuFiles.maxPage, packed > 0, packed <= YomuFiles.maxPage,
                  local != UInt64(UInt32.max), local + 30 <= total else { throw YomuFiles.error("This archive needs the complete-download reader.") }
            expanded += size; guard expanded <= YomuFiles.maxTotal else { throw YomuFiles.error("Expanded comic exceeds the reading limit.") }
            entries.append(Entry(name: name, method: Int(method), crc: crc, packed: packed, size: size, offset: local))
        }
        guard !entries.isEmpty else { throw YomuFiles.error("No comic images found.") }
        return entries.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }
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
    static func unpack(_ data: Data, entry: Entry) throws -> Data {
        var result: Data
        if entry.method == 0 { result = data }
        else {
            var stream = z_stream()
            guard inflateInit2_(&stream, -MAX_WBITS, ZLIB_VERSION, Int32(MemoryLayout<z_stream>.size)) == Z_OK else { throw YomuFiles.error("Decompressor unavailable.") }
            defer { inflateEnd(&stream) }
            result = Data(count: Int(entry.size))
            let status: Int32 = result.withUnsafeMutableBytes { output in
                data.withUnsafeBytes { input in
                    stream.next_in = UnsafeMutablePointer(mutating: input.bindMemory(to: Bytef.self).baseAddress!)
                    stream.avail_in = uInt(data.count)
                    stream.next_out = output.bindMemory(to: Bytef.self).baseAddress!
                    stream.avail_out = uInt(entry.size)
                    return inflate(&stream, Z_FINISH)
                }
            }
            guard status == Z_STREAM_END, stream.total_out == entry.size, stream.total_in == data.count else { throw YomuFiles.error("This comic page is damaged.") }
        }
        let crc = result.withUnsafeBytes { crc32(0, $0.bindMemory(to: Bytef.self).baseAddress, uInt(result.count)) }
        guard result.count == entry.size, UInt32(crc) == entry.crc else { throw YomuFiles.error("Comic page checksum failed.") }
        return result
    }
    static func clear(_ id: String) throws { try YomuFiles.remove(YomuFiles.root("streams").appendingPathComponent(YomuFiles.safeID(id))) }
}
