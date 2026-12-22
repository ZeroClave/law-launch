// Run on macOS with: swift scripts/app-icon.swift [--ico-only]
import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

let fm = FileManager.default
let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
let asset = root.appendingPathComponent("src/zeroclave-mark.png")
let destination = root.appendingPathComponent("electron/assets/ZeroClave.icns")
guard let source = CGImageSourceCreateWithURL(asset as CFURL, nil),
      let mark = CGImageSourceCreateImageAtIndex(source, 0, nil),
      let rgb = CGColorSpace(name: CGColorSpace.sRGB) else {
    fatalError("Cannot load ZeroClave mark or sRGB profile")
}

func frame(_ pixels: Int) -> CGImage {
    let ctx = CGContext(data: nil, width: pixels, height: pixels,
                        bitsPerComponent: 8, bytesPerRow: pixels * 4, space: rgb,
                        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    let scale = CGFloat(pixels) / 1024
    ctx.scaleBy(x: scale, y: scale)
    let tile = CGRect(x: 100, y: 100, width: 824, height: 824)
    let bounds = CGPath(roundedRect: tile, cornerWidth: 186, cornerHeight: 186, transform: nil)
    ctx.saveGState()
    ctx.setShadow(offset: CGSize(width: 0, height: -10 * scale), blur: 22 * scale,
                  color: CGColor(red: 0.08, green: 0.14, blue: 0.26, alpha: 0.24))
    ctx.addPath(bounds)
    ctx.setFillColor(CGColor(gray: 1, alpha: 1))
    ctx.fillPath()
    ctx.restoreGState()

    ctx.addPath(bounds)
    ctx.clip()
    let colors = [CGColor(red: 1, green: 1, blue: 1, alpha: 1),
                  CGColor(red: 0.89, green: 0.93, blue: 1, alpha: 1)]
    let gradient = CGGradient(colorsSpace: rgb, colors: colors as CFArray, locations: nil)!
    ctx.drawLinearGradient(gradient, start: CGPoint(x: 512, y: tile.maxY),
                           end: CGPoint(x: 512, y: tile.minY), options: [])
    let width: CGFloat = pixels <= 32 ? 654 : 610
    let height = width * CGFloat(mark.height) / CGFloat(mark.width)
    ctx.interpolationQuality = .high
    ctx.draw(mark, in: CGRect(x: 512 - width / 2, y: 512 - height / 2, width: width, height: height))
    return ctx.makeImage()!
}

func verified(_ data: Data, sizes: [Int], output: URL) throws {
    guard let source = CGImageSourceCreateWithData(data as CFData, nil) else {
        throw CocoaError(.fileReadCorruptFile)
    }
    let decoded = (0..<CGImageSourceGetCount(source)).compactMap { index -> Int? in
        guard let image = CGImageSourceCreateImageAtIndex(source, index, nil),
              image.width == image.height else { return nil }
        return image.width
    }
    guard decoded.sorted() == sizes.sorted() else { throw CocoaError(.fileReadCorruptFile) }
    try data.write(to: output, options: .atomic)
    print("\(output.lastPathComponent) verified: \(decoded.sorted())")
}

// Windows ICO uses a little-endian table followed by independent PNG frames.
func windowsIcon(_ output: URL) throws {
    let sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
    var directory = Data([0, 0, 1, 0, UInt8(sizes.count), 0])
    var payload = Data()
    for size in sizes {
        let data = NSMutableData()
        let png = CGImageDestinationCreateWithData(data, UTType.png.identifier as CFString, 1, nil)!
        CGImageDestinationAddImage(png, frame(size), nil)
        guard CGImageDestinationFinalize(png) else { throw CocoaError(.fileWriteUnknown) }
        let dimension = UInt8(size == 256 ? 0 : size)
        directory.append(contentsOf: [dimension, dimension, 0, 0, 1, 0, 32, 0])
        let offset = 6 + 16 * sizes.count + payload.count
        for n in [data.length, offset] {
            withUnsafeBytes(of: UInt32(n).littleEndian) { directory.append(contentsOf: $0) }
        }
        payload.append(data as Data)
    }
    try verified(directory + payload, sizes: sizes, output: output)
}

try fm.createDirectory(at: destination.deletingLastPathComponent(), withIntermediateDirectories: true)
try windowsIcon(destination.deletingPathExtension().appendingPathExtension("ico"))
if CommandLine.arguments.contains("--ico-only") { exit(0) }

// iconutil needs both scale variants, including repeated pixel sizes.
let temp = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
let set = temp.appendingPathComponent("ZeroClave.iconset", isDirectory: true)
try fm.createDirectory(at: set, withIntermediateDirectories: true)
defer { try? fm.removeItem(at: temp) }
for points in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let label = "\(points)x\(points)" + (scale == 2 ? "@2x" : "")
        let path = set.appendingPathComponent("icon_\(label).png")
        let png = CGImageDestinationCreateWithURL(path as CFURL, UTType.png.identifier as CFString, 1, nil)!
        CGImageDestinationAddImage(png, frame(points * scale), nil)
        guard CGImageDestinationFinalize(png) else { fatalError("PNG export failed") }
    }
}
let icon = temp.appendingPathComponent("ZeroClave.icns")
let tool = Process()
tool.executableURL = URL(fileURLWithPath: "/usr/bin/iconutil")
tool.arguments = ["--convert", "icns", "--output", icon.path, set.path]
try tool.run()
tool.waitUntilExit()
guard tool.terminationStatus == 0 else { throw CocoaError(.fileWriteUnknown) }
try verified(Data(contentsOf: icon), sizes: [16, 32, 32, 64, 128, 256, 256, 512, 512, 1024], output: destination)
