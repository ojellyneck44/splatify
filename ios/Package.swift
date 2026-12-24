// swift-tools-version: 6.0
import PackageDescription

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
            ]
        ),
    ]
)
