import Foundation
import UIKit
import PDFKit
import ZIPFoundation
import PLzmaSDK
import ImageIO

enum YomuArchives {
    static let queue = DispatchQueue(label: "com.ween.reader.archives", qos: .userInitiated)
    struct Manifest: Codable { let signature: String; let pages: [String]; let sizes: [Int] }

    static func format(_ url: URL) throws -> String {
        if try url.resourceValues(forKeys: [.isDirectoryKey]).isDirectory == true { return "folder" }
        if YomuFiles.isImage(url.path) { return "image" }
        let handle = try FileHandle(forReadingFrom: url); defer { try? handle.close() }
        let magic = try handle.read(upToCount: 8) ?? Data()
        if magic.starts(with: [0x50, 0x4b]) {
            if url.pathExtension.lowercased() == "epub" { return "epub" }
            if let archive = try? ZIPFoundation.Archive(url: url, accessMode: .read), let entry = archive["mimetype"], entry.uncompressedSize <= 256 {
                var type = Data()
                _ = try archive.extract(entry, consumer: { bytes in
                    guard type.count + bytes.count <= 256 else { throw YomuFiles.error("Invalid EPUB header.") }; type.append(bytes)
                })
                if String(data: type, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) == "application/epub+zip" { return "epub" }
            }
            return "cbz"
        }
        if magic.starts(with: [0x52, 0x61, 0x72, 0x21]) { return "cbr" }
        if magic.starts(with: [0x25, 0x50, 0x44, 0x46]) { return "pdf" }
        if magic.starts(with: [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]) { return "7z" }
        return "unknown"
    }
    static func rar(_ url: URL, _ destination: URL?, _ password: String?) throws -> Int {
        var message = [CChar](repeating: 0, count: 1024)
        let count = url.path.withCString { path in
            (password ?? "").withCString { secret in
                if let destination { return destination.path.withCString { target in YomuReadRAR(path, secret, target, &message, 1024) } }
                return YomuReadRAR(path, secret, nil, &message, 1024)
            }
        }
        guard count >= 0 else { throw YomuFiles.error(String(cString: message)) }
        return Int(count)
    }
    static func zipEntries(_ url: URL) throws -> (ZIPFoundation.Archive, [ZIPFoundation.Entry]) {
        let archive = try ZIPFoundation.Archive(url: url, accessMode: .read)
        var entries: [ZIPFoundation.Entry] = []; var count = 0; var total: UInt64 = 0
        for entry in archive {
            count += 1; try YomuFiles.checkPath(entry.path)
            guard count <= 4000, entry.type != .symlink else { throw YomuFiles.error("Too many entries or unsafe archive links.") }
            if entry.type == .file && YomuFiles.isImage(entry.path) {
                guard entry.uncompressedSize <= UInt64(YomuFiles.maxPage) else { throw YomuFiles.error("Page extraction size limit exceeded.") }
                total += entry.uncompressedSize
                guard total <= UInt64(YomuFiles.maxTotal) else { throw YomuFiles.error("Archive extraction size limit exceeded.") }
                entries.append(entry)
            }
        }
        return (archive, entries)
    }
    static func seven(_ url: URL, _ password: String?) throws -> (PLzmaSDK.Decoder, [PLzmaSDK.Item]) {
        let decoder = try PLzmaSDK.Decoder(stream: PLzmaSDK.InStream(path: PLzmaSDK.Path(url.path)), fileType: .sevenZ)
        if let password, !password.isEmpty { try decoder.setPassword(password) }
        guard try decoder.open() else { throw YomuFiles.error("The 7z archive needs its correct password or is damaged.") }
        let count = try decoder.count()
        guard count <= 4000 else { throw YomuFiles.error("This archive has too many entries.") }
        var items: [PLzmaSDK.Item] = []; var total: UInt64 = 0
        for index in 0..<count {
            let item = try decoder.item(at: index), name = try item.path().description
            try YomuFiles.checkPath(name)
            if !item.isDir && YomuFiles.isImage(name) {
                if item.encrypted && (password ?? "").isEmpty { throw YomuFiles.error("This archive needs its password.") }
                guard item.size <= UInt64(YomuFiles.maxPage) else { throw YomuFiles.error("Page extraction size limit exceeded.") }
                total += item.size
                guard total <= UInt64(YomuFiles.maxTotal) else { throw YomuFiles.error("Archive extraction size limit exceeded.") }
                items.append(item)
            }
        }
        return (decoder, items)
    }
    static func inspect(_ value: String, _ password: String?) throws -> [String: Any] {
        let url = try YomuFiles.local(value), type = try format(url)
        let count: Int
        do {
            switch type {
            case "cbz", "epub": count = try zipEntries(url).1.count
            case "cbr": count = try rar(url, nil, password)
            case "7z": count = try seven(url, password).1.count
            case "pdf":
                guard let document = PDFDocument(url: url) else { throw YomuFiles.error("This PDF could not be opened.") }
                if document.isLocked, !document.unlock(withPassword: password ?? "") { throw YomuFiles.error("This PDF needs its password.") }
                count = document.pageCount
            case "folder": count = try YomuFiles.images(url).count
            case "image": try YomuFiles.validateImage(url); count = 1
            default: count = 0
            }
            guard count <= 4000 else { throw YomuFiles.error("Too many comic pages.") }
            return ["pageCount": count, "format": type, "valid": count > 0]
        } catch {
            let message = (error as? PLzmaSDK.Exception).map { $0.what + " " + $0.reason } ?? error.localizedDescription
            if message.range(of: "password|encrypted", options: [.regularExpression, .caseInsensitive]) != nil {
                return ["pageCount": 0, "format": type, "valid": false, "reason": message]
            }
            throw error
        }
    }
    static func prepare(_ value: String, _ id: String, _ password: String?) throws -> [String] {
        let url = try YomuFiles.local(value), destination = try YomuFiles.root("pages").appendingPathComponent(YomuFiles.safeID(id), isDirectory: true)
        let info = try url.resourceValues(forKeys: [.fileSizeKey, .contentModificationDateKey])
        let signature = "\(info.fileSize ?? 0):\(info.contentModificationDate?.timeIntervalSince1970 ?? 0)"
        let marker = destination.appendingPathComponent(".complete.json")
        if let data = try? Data(contentsOf: marker), let manifest = try? JSONDecoder().decode(Manifest.self, from: data), manifest.signature == signature, manifest.pages.count == manifest.sizes.count,
           manifest.pages.enumerated().allSatisfy({ index, name in
               guard let size = try? destination.appendingPathComponent(name).resourceValues(forKeys: [.fileSizeKey]).fileSize else { return false }
               return size == manifest.sizes[index]
           }) { return manifest.pages.map { destination.appendingPathComponent($0).absoluteString } }
        try YomuFiles.remove(destination); try YomuFiles.manager.createDirectory(at: destination, withIntermediateDirectories: true)
        do {
            switch try format(url) {
            case "cbz", "epub":
                let (archive, entries) = try zipEntries(url)
                var expanded = 0
                for entry in entries {
                    let output = destination.appendingPathComponent(entry.path)
                    try YomuFiles.manager.createDirectory(at: output.deletingLastPathComponent(), withIntermediateDirectories: true)
                    guard YomuFiles.manager.createFile(atPath: output.path, contents: nil) else { throw YomuFiles.error("Could not create a page file.") }
                    let file = try FileHandle(forWritingTo: output); defer { try? file.close() }
                    var written = 0
                    _ = try archive.extract(entry, consumer: { data in
                        written += data.count
                        expanded += data.count
                        guard written <= YomuFiles.maxPage, expanded <= YomuFiles.maxTotal else { throw YomuFiles.error("Page or archive extraction limit exceeded.") }
                        try file.write(contentsOf: data)
                    })
                }
            case "cbr": _ = try rar(url, destination, password)
            case "7z":
                let (decoder, items) = try seven(url, password), streams = try PLzmaSDK.ItemOutStreamArray()
                for item in items {
                    let output = destination.appendingPathComponent(try item.path().description)
                    try YomuFiles.manager.createDirectory(at: output.deletingLastPathComponent(), withIntermediateDirectories: true)
                    try streams.add(item: item, stream: PLzmaSDK.OutStream(path: PLzmaSDK.Path(output.path)))
                }
                guard try decoder.extract(itemsToStreams: streams) else { throw YomuFiles.error("The 7z could not be extracted. Check its password.") }
            case "pdf": try renderPDF(url, destination, password)
            case "folder":
                for (index, page) in try YomuFiles.images(url).enumerated() { try YomuFiles.manager.copyItem(at: page, to: destination.appendingPathComponent(String(format: "%05d.%@", index, page.pathExtension))) }
            case "image": try YomuFiles.manager.copyItem(at: url, to: destination.appendingPathComponent("00000.\(url.pathExtension)"))
            default: throw YomuFiles.error("This file is not a supported comic format.")
            }
            let pages = try YomuFiles.images(destination)
            guard !pages.isEmpty else { throw YomuFiles.error("The comic has no readable images.") }
            var total = 0, sizes: [Int] = []
            for page in pages {
                let size = try page.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
                total += size; guard size <= YomuFiles.maxPage, total <= YomuFiles.maxTotal else { throw YomuFiles.error("Extracted comic exceeds the safe size limit.") }
                try YomuFiles.validateImage(page); sizes.append(size)
            }
            let manifest = Manifest(signature: signature, pages: pages.map { String($0.path.dropFirst(destination.path.count + 1)) }, sizes: sizes)
            try JSONEncoder().encode(manifest).write(to: marker, options: .atomic)
            return pages.map(\.absoluteString)
        } catch { try? YomuFiles.remove(destination); throw error }
    }
    static func clear(_ id: String) throws {
        try YomuFiles.remove(YomuFiles.root("pages").appendingPathComponent(YomuFiles.safeID(id)))
        let panels = try YomuFiles.root("panels")
        for file in try YomuFiles.manager.contentsOfDirectory(at: panels, includingPropertiesForKeys: nil) where file.lastPathComponent.hasPrefix(id) { try YomuFiles.remove(file) }
    }
    private static func renderPDF(_ url: URL, _ destination: URL, _ password: String?) throws {
        guard let document = PDFDocument(url: url), document.pageCount <= 4000 else { throw YomuFiles.error("This PDF is damaged or has too many pages.") }
        if document.isLocked, !document.unlock(withPassword: password ?? "") { throw YomuFiles.error("This PDF needs its password.") }
        var total = 0
        for index in 0..<document.pageCount {
            try autoreleasepool {
                guard let page = document.page(at: index) else { throw YomuFiles.error("Missing PDF page.") }
                let bounds = page.bounds(for: .mediaBox)
                guard bounds.width.isFinite, bounds.height.isFinite, bounds.width > 0, bounds.height > 0 else { throw YomuFiles.error("Invalid PDF dimensions.") }
                let scale = min(2400 / bounds.width, 12000 / bounds.height, 3)
                let size = CGSize(width: max(1, ceil(bounds.width * scale)), height: max(1, ceil(bounds.height * scale)))
                let format = UIGraphicsImageRendererFormat(); format.scale = 1; format.opaque = true
                let data = UIGraphicsImageRenderer(size: size, format: format).jpegData(withCompressionQuality: 0.95) { context in
                    UIColor.white.setFill(); context.fill(CGRect(origin: .zero, size: size))
                    context.cgContext.translateBy(x: 0, y: size.height); context.cgContext.scaleBy(x: scale, y: -scale)
                    page.draw(with: .mediaBox, to: context.cgContext)
                }
                total += data.count; guard total <= YomuFiles.maxTotal else { throw YomuFiles.error("PDF extraction exceeds the safe size limit.") }
                try data.write(to: destination.appendingPathComponent(String(format: "%05d.jpg", index)), options: .atomic)
            }
        }
    }
}
