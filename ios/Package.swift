// swift-tools-version: 6.0
import Foundation
import PackageDescription

let sim = ProcessInfo.processInfo.environment["SIM"] != nil // SIM=1 xtool dev build --triple arm64-apple-ios17.0-simulator

let package = Package(
    name: "Splatify",
    platforms: [
        .iOS(.v17),
    ],
    products: [
        .library(
            name: "Splatify",
            targets: ["Splatify"]
        ),
    ],
    targets: [
        .target(
            name: "Splatify",
            path: "Sources/Splatify",
            resources: [
                .process("Resources"),
                .copy("Web"), // the site's engine: node bundle-web.mjs
            ],
            linkerSettings: [
                .linkedFramework("AVFoundation"),
                .linkedFramework("WebKit"),
                .linkedFramework("JavaScriptCore"),
                .linkedFramework("CoreMotion"),
                .linkedFramework("AuthenticationServices"),
                .linkedFramework("PhotosUI"),
                // xtool says "made with the iOS 17 SDK", and iOS then runs the app in its old look, without the zoom into pages
                .unsafeFlags(["-Xlinker", "-platform_version", "-Xlinker", sim ? "ios-simulator" : "ios", "-Xlinker", "17.0", "-Xlinker", "27.1"]),
            ]
        ),
    ]
)
