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
            ],
            linkerSettings: [
                .linkedFramework("Metal"),
                .linkedFramework("MetalKit"),
                .linkedFramework("ARKit"),
                .linkedFramework("AVFoundation"),
                .linkedFramework("CoreMotion"),
                .linkedFramework("CoreImage"),
                .linkedFramework("Accelerate"),
                .linkedFramework("Vision"),
                .linkedFramework("AuthenticationServices"),
                .linkedFramework("PhotosUI"),
                .linkedFramework("BackgroundTasks"),
            ]
        ),
    ]
)
