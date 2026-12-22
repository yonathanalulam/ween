import Foundation

enum YomuPathCore {
    // Saved local records belong to this app. iOS may move its container on an
    // update; only Documents-relative locations can follow it to the new root.
    static func rebase(_ url: URL, documents: URL) -> URL {
        guard url.isFileURL,
              let prefix = url.path.range(of: "^.*/Containers/Data/Application/[A-Fa-f0-9-]+/Documents/", options: .regularExpression) else { return url }
        let suffix = String(url.path[prefix.upperBound...])
        guard !suffix.contains("\\"), !suffix.contains("\0"),
              !suffix.split(separator: "/").contains(where: { $0 == "." || $0 == ".." }) else { return url }
        return documents.appendingPathComponent(suffix)
    }
}
