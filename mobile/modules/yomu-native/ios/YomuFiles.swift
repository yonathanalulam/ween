import Foundation
import ImageIO

enum YomuFiles {
    static let manager = FileManager.default
    static let maxPage = 128 * 1024 * 1024
    static let maxTotal = 2 * 1024 * 1024 * 1024
    static let extensions = Set(["jpg", "jpeg", "png", "webp", "gif", "avif"])

    static func error(_ message: String) -> NSError { NSError(domain: "Yomu", code: 1, userInfo: [NSLocalizedDescriptionKey: message]) }
    static func root(_ component: String) throws -> URL {
        let library = try manager.url(for: .documentDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        var url = library.appendingPathComponent("Yomu/\(component)", isDirectory: true)
        try manager.createDirectory(at: url, withIntermediateDirectories: true)
        var values = URLResourceValues(); values.isExcludedFromBackup = true
        try url.setResourceValues(values)
        return url
    }
    static func safeID(_ value: String) throws -> String {
        guard !value.isEmpty, value.count <= 160, value.range(of: "^[A-Za-z0-9._-]+$", options: .regularExpression) != nil, value != ".", value != ".." else { throw error("Invalid library identifier.") }
        return value
    }
    static func local(_ value: String) throws -> URL {
        guard let url = URL(string: value), url.isFileURL else { throw error("Choose a local comic file.") }
        let documents = try manager.url(for: .documentDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        let resolved = YomuPathCore.rebase(url, documents: documents).standardizedFileURL.resolvingSymlinksInPath()
        let home = URL(fileURLWithPath: NSHomeDirectory()).resolvingSymlinksInPath().path + "/"
        guard resolved.path.hasPrefix(home) else { throw error("Import the file into Ween before opening it.") }
        let imported = URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Documents/comics", isDirectory: true).resolvingSymlinksInPath()
        if resolved.path.hasPrefix(imported.path + "/") {
            var root = imported, values = URLResourceValues(); values.isExcludedFromBackup = true
            try root.setResourceValues(values)
        }
        return resolved
    }
    static func checkPath(_ name: String) throws {
        guard !name.isEmpty, !name.hasPrefix("/"), !name.contains("\\"), !name.contains(":"), !name.contains("\0"), !name.split(separator: "/").contains("..") else { throw error("Unsafe archive path.") }
    }
    static func isImage(_ path: String) -> Bool { extensions.contains(URL(fileURLWithPath: path).pathExtension.lowercased()) }
    static func images(_ folder: URL) throws -> [URL] {
        guard let enumerator = manager.enumerator(at: folder, includingPropertiesForKeys: [.isRegularFileKey, .isSymbolicLinkKey], options: [.skipsHiddenFiles]) else { return [] }
        var result: [URL] = []
        for case let file as URL in enumerator {
            let values = try file.resourceValues(forKeys: [.isRegularFileKey, .isSymbolicLinkKey])
            if values.isSymbolicLink == true { throw error("Archive links are not supported.") }
            if values.isRegularFile == true && isImage(file.path) { result.append(file) }
            if result.count > 4000 { throw error("Too many comic pages.") }
        }
        return result.sorted { $0.path.localizedStandardCompare($1.path) == .orderedAscending }
    }
    static func remove(_ url: URL) throws { if manager.fileExists(atPath: url.path) { try manager.removeItem(at: url) } }
    static func validateImage(_ url: URL) throws {
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil), let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = properties[kCGImagePropertyPixelWidth] as? Int, let height = properties[kCGImagePropertyPixelHeight] as? Int,
              width > 0, height > 0, width <= 32000, height <= 32000, Int64(width) * Int64(height) <= 128_000_000 else { throw error("This page is not a safe, supported image.") }
    }
}
