import Foundation
import UIKit
import ImageIO

enum YomuPanels {
    static func prepare(_ value: String, key: String) throws -> [String] {
        let source = try YomuFiles.local(value), folder = try YomuFiles.root("panels/\(YomuFiles.safeID(key))")
        let marker = folder.appendingPathComponent(".complete")
        let info = try source.resourceValues(forKeys: [.fileSizeKey, .contentModificationDateKey])
        let signature = "\(info.fileSize ?? 0):\(info.contentModificationDate?.timeIntervalSince1970 ?? 0)"
        if (try? String(contentsOf: marker, encoding: .utf8)) == signature {
            let images = try YomuFiles.images(folder); if !images.isEmpty { return images.map(\.absoluteString) }
        }
        guard let imageSource = CGImageSourceCreateWithURL(source as CFURL, nil),
              let image = CGImageSourceCreateThumbnailAtIndex(imageSource, 0, [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceThumbnailMaxPixelSize: 1600, kCGImageSourceCreateThumbnailWithTransform: true] as CFDictionary) else { return [value] }
        let width = image.width, height = image.height
        var pixels = [UInt8](repeating: 0, count: width * height * 4)
        guard let context = CGContext(data: &pixels, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width * 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return [value] }
        context.draw(image, in: CGRect(x: 0, y: 0, width: CGFloat(width), height: CGFloat(height)))
        func brightness(_ x: Int, _ y: Int) -> Int { let offset = (y * width + x) * 4; return (Int(pixels[offset]) + Int(pixels[offset + 1]) + Int(pixels[offset + 2])) / 3 }
        let dark = [brightness(0, 0), brightness(width - 1, 0), brightness(0, height - 1), brightness(width - 1, height - 1)].reduce(0, +) / 4 < 45
        func background(_ x: Int, _ y: Int) -> Bool { let value = brightness(x, y); return value > 244 || (dark && value < 18) }
        func ranges(_ blank: [Bool]) -> [Range<Int>] {
            var result: [Range<Int>] = [], start = 0, index = 0
            while index < blank.count {
                if !blank[index] { index += 1; continue }
                let begin = index; while index < blank.count && blank[index] { index += 1 }
                if index - begin >= max(3, blank.count / 300) { if begin > start { result.append(start..<begin) }; start = index }
            }
            if start < blank.count { result.append(start..<blank.count) }; return result
        }
        let rows = (0..<height).map { y in (0..<width).filter { background($0, y) }.count >= Int(Double(width) * 0.985) }
        var boxes: [CGRect] = []
        for row in ranges(rows) where row.count > 8 {
            let columns = (0..<width).map { x in row.filter { background(x, $0) }.count >= Int(Double(row.count) * 0.94) }
            for column in ranges(columns) where column.count > width / 30 && row.count > height / 30 {
                boxes.append(CGRect(x: CGFloat(column.lowerBound), y: CGFloat(row.lowerBound), width: CGFloat(column.count), height: CGFloat(row.count)))
            }
        }
        guard boxes.count > 1, boxes.count <= 40 else { return [value] }
        try YomuFiles.remove(folder); try YomuFiles.manager.createDirectory(at: folder, withIntermediateDirectories: true)
        for (index, box) in boxes.enumerated() {
            guard let crop = image.cropping(to: box), let data = UIImage(cgImage: crop).jpegData(compressionQuality: 0.95) else { throw YomuFiles.error("Could not prepare a comic panel.") }
            try data.write(to: folder.appendingPathComponent(String(format: "%04d.jpg", index)), options: .atomic)
        }
        try signature.write(to: marker, atomically: true, encoding: .utf8)
        return try YomuFiles.images(folder).map(\.absoluteString)
    }
}
