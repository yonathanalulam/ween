import XCTest
import zlib
@testable import YomuZipCore
import YomuRARCore

final class CoreTests: XCTestCase {
    func testSavedPathsFollowUpdatedAppContainer() throws {
        let documents = URL(fileURLWithPath: "/var/mobile/Containers/Data/Application/BBBB-BBBB/Documents", isDirectory: true)
        let old = URL(fileURLWithPath: "/private/var/mobile/Containers/Data/Application/AAAA-AAAA/Documents/Yomu/book one.cbz")
        XCTAssertEqual(YomuPathCore.rebase(old, documents: documents), documents.appendingPathComponent("Yomu/book one.cbz"))
        for value in ["https://example.com/book.cbz", "file:///data/user/book.cbz", "file:///var/mobile/Containers/Data/Application/AAAA-AAAA/Library/book.cbz"] {
            let url = try XCTUnwrap(URL(string: value))
            XCTAssertEqual(YomuPathCore.rebase(url, documents: documents), url)
        }
    }
    func central(_ name: String, flags: UInt16 = 0, size: UInt32 = 12, local: UInt32 = 0) -> Data {
        var bytes = Data(repeating: 0, count: 46)
        func put16(_ value: UInt16, _ position: Int) { bytes[position] = UInt8(truncatingIfNeeded: value); bytes[position + 1] = UInt8(truncatingIfNeeded: value >> 8) }
        func put32(_ value: UInt32, _ position: Int) { for i in 0..<4 { bytes[position + i] = UInt8(truncatingIfNeeded: value >> (8 * i)) } }
        put32(0x02014b50, 0); put16(flags, 8); put16(8, 10); put32(12, 20); put32(size, 24); put16(UInt16(name.utf8.count), 28); put32(local, 42)
        bytes.append(Data(name.utf8)); return bytes
    }
    func testNaturalOrderAndBounds() throws {
        let data = central("10.png") + central("2.png")
        XCTAssertEqual(try YomuZipCore.directory(data, count: 2, total: 10000).map(\.name), ["2.png", "10.png"])
        XCTAssertThrowsError(try YomuZipCore.directory(data.dropLast(), count: 2, total: 10000))
        XCTAssertThrowsError(try YomuZipCore.directory(data, count: 4001, total: 10000))
        XCTAssertThrowsError(try YomuZipCore.u32(Data(), Int.max))
    }
    func testRejectsTraversalEncryptionAndOversizedPages() {
        for data in [central("../escape.png"), central("/escape.png"), central("a\\escape.png"), central("a.png", flags: 1), central("a.png", size: UInt32.max), central("a.png", local: UInt32.max)] {
            XCTAssertThrowsError(try YomuZipCore.directory(data, count: 1, total: 10000))
        }
    }
    func testStoredPagesRequireExactSizeAndCRC() throws {
        let bytes = Data("a comic page".utf8)
        let crc = bytes.withUnsafeBytes { crc32(0, $0.bindMemory(to: Bytef.self).baseAddress, uInt(bytes.count)) }
        let entry = YomuZipCore.Entry(name: "1.png", method: 0, crc: UInt32(crc), packed: UInt64(bytes.count), size: UInt64(bytes.count), offset: 0)
        XCTAssertEqual(try YomuZipCore.unpack(bytes, entry: entry), bytes)
        var damaged = bytes; damaged[0] ^= 1
        XCTAssertThrowsError(try YomuZipCore.unpack(damaged, entry: entry))
    }
    func testDeflatedPageCRC() throws {
        // Raw Deflate bytes generated from the public-domain string "a comic page".
        let bytes = Data([75, 84, 72, 206, 207, 205, 76, 86, 40, 72, 76, 79, 5, 0])
        let expected = Data("a comic page".utf8)
        let crc = expected.withUnsafeBytes { crc32(0, $0.bindMemory(to: Bytef.self).baseAddress, uInt(expected.count)) }
        let entry = YomuZipCore.Entry(name: "1.png", method: 8, crc: UInt32(crc), packed: UInt64(bytes.count), size: UInt64(expected.count), offset: 0)
        XCTAssertEqual(try YomuZipCore.unpack(bytes, entry: entry), expected)
    }
    func readRAR(_ name: String, password: String?) -> (Int32, String) {
        let url = Bundle.module.url(forResource: name, withExtension: "rar", subdirectory: "Fixtures")!
        var message = [CChar](repeating: 0, count: 1024)
        let result = url.path.withCString { path in (password ?? "").withCString { secret in YomuReadRAR(path, secret, nil, &message, 1024) } }
        return (result, String(cString: message))
    }
    func testRarIgnoresNonImageFiles() { XCTAssertEqual(readRAR("test", password: nil).0, 0) }
    func testRar4And5EncryptedHeadersUseProvidedPassword() {
        for name in ["encrypted-header", "encrypted-header.v5"] {
            XCTAssertLessThan(readRAR(name, password: nil).0, 0)
            XCTAssertEqual(readRAR(name, password: "password").0, 0)
            XCTAssertLessThan(readRAR(name, password: "wrong").0, 0)
        }
    }
}
