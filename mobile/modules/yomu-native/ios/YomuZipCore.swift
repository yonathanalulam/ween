import Foundation
import zlib

enum YomuZipCore {
    static let maxPage = 128 * 1024 * 1024
    static let maxTotal = 2 * 1024 * 1024 * 1024
    static func error(_ message: String) -> NSError { NSError(domain: "YomuZIP", code: 1, userInfo: [NSLocalizedDescriptionKey: message]) }
    static func isImage(_ name: String) -> Bool { ["jpg", "jpeg", "png", "webp", "gif", "avif"].contains(URL(fileURLWithPath: name).pathExtension.lowercased()) }
    static func checkPath(_ name: String) throws {
        guard !name.isEmpty, !name.hasPrefix("/"), !name.contains("\\"), !name.contains(":"), !name.contains("\0"), !name.split(separator: "/").contains("..") else { throw error("Unsafe archive path.") }
    }
    struct Entry: Codable { let name: String; let method: Int; let crc: UInt32; let packed: UInt64; let size: UInt64; let offset: UInt64 }
    struct Index: Codable { let source: String; let total: UInt64; let entries: [Entry] }
    static func u16(_ data: Data, _ offset: Int) throws -> UInt16 {
        guard data.count >= 2, offset >= 0, offset <= data.count - 2 else { throw YomuZipCore.error("Truncated ZIP data.") }
        return UInt16(data[offset]) | UInt16(data[offset + 1]) << 8
    }
    static func u32(_ data: Data, _ offset: Int) throws -> UInt32 {
        guard data.count >= 4, offset >= 0, offset <= data.count - 4 else { throw YomuZipCore.error("Truncated ZIP data.") }
        return UInt32(data[offset]) | UInt32(data[offset + 1]) << 8 | UInt32(data[offset + 2]) << 16 | UInt32(data[offset + 3]) << 24
    }
    static func directory(_ data: Data, count: Int, total: UInt64) throws -> [Entry] {
        guard count >= 0, count <= 4000 else { throw YomuZipCore.error("Too many archive entries.") }
        var entries: [Entry] = [], offset = 0; var expanded: UInt64 = 0
        for _ in 0..<count {
            guard try u32(data, offset) == 0x02014b50, offset + 46 <= data.count else { throw YomuZipCore.error("Damaged ZIP directory.") }
            let flags = try u16(data, offset + 8), method = try u16(data, offset + 10), crc = try u32(data, offset + 16)
            let packed = UInt64(try u32(data, offset + 20)), size = UInt64(try u32(data, offset + 24)), local = UInt64(try u32(data, offset + 42))
            let nameSize = Int(try u16(data, offset + 28)), extra = Int(try u16(data, offset + 30)), comment = Int(try u16(data, offset + 32))
            let end = offset + 46 + nameSize + extra + comment
            guard end <= data.count else { throw YomuZipCore.error("Truncated ZIP entry.") }
            let bytes = data.subdata(in: offset + 46..<offset + 46 + nameSize)
            guard let name = String(data: bytes, encoding: .utf8) ?? String(data: bytes, encoding: .isoLatin1) else { throw YomuZipCore.error("Unsupported file name.") }
            try YomuZipCore.checkPath(name); offset = end
            if !YomuZipCore.isImage(name) || name.hasPrefix("__MACOSX/") { continue }
            guard flags & 1 == 0, [0, 8].contains(method), size > 0, size <= YomuZipCore.maxPage, packed > 0, packed <= YomuZipCore.maxPage,
                  local != UInt64(UInt32.max), local + 30 <= total else { throw YomuZipCore.error("This archive needs the complete-download reader.") }
            expanded += size; guard expanded <= YomuZipCore.maxTotal else { throw YomuZipCore.error("Expanded comic exceeds the reading limit.") }
            entries.append(Entry(name: name, method: Int(method), crc: crc, packed: packed, size: size, offset: local))
        }
        guard !entries.isEmpty else { throw YomuZipCore.error("No comic images found.") }
        return entries.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }
    static func unpack(_ data: Data, entry: Entry) throws -> Data {
        guard entry.size > 0, entry.size <= maxPage, entry.packed == data.count, [0, 8].contains(entry.method) else { throw error("Unsafe compressed page metadata.") }
        var result: Data
        if entry.method == 0 { result = data }
        else {
            var stream = z_stream()
            guard inflateInit2_(&stream, -MAX_WBITS, ZLIB_VERSION, Int32(MemoryLayout<z_stream>.size)) == Z_OK else { throw YomuZipCore.error("Decompressor unavailable.") }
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
            guard status == Z_STREAM_END, stream.total_out == entry.size, stream.total_in == data.count else { throw YomuZipCore.error("This comic page is damaged.") }
        }
        let crc = result.withUnsafeBytes { crc32(0, $0.bindMemory(to: Bytef.self).baseAddress, uInt(result.count)) }
        guard result.count == entry.size, UInt32(crc) == entry.crc else { throw YomuZipCore.error("Comic page checksum failed.") }
        return result
    }
}
