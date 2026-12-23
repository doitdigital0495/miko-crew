// swift-tools-version: 6.1
import PackageDescription

let package = Package(
    name: "MikoCrewKit",
    // The phone's words come from the catalog's Apple string files, English first (docs/i18n.md, "On the phone").
    defaultLocalization: "en",
    platforms: [.iOS(.v18), .macOS(.v15)],
    products: [
        .library(name: "MikoCrewKit", targets: ["MikoCrewKit"]),
        // INF-4794: the notification part opens card pushes with this alone (docs/ios.md, "Card pushes").
        .library(name: "MikoCrewPush", targets: ["MikoCrewPush"]),
        // INF-7417: the Home Screen widget's record, for the notification part to write linking this alone (INF-7404
        // piece 3); the widget part reads it through MikoCrewKit (docs/ios.md, "The Home Screen widget").
        .library(name: "MikoCrewGlance", targets: ["MikoCrewGlance"]),
    ],
    dependencies: [
        .package(url: "https://github.com/apple/swift-certificates.git", exact: "1.21.0"),
        // INF-1183: joining a home by its address signs in over SSH.
        .package(url: "https://github.com/apple/swift-nio-ssh.git", exact: "0.9.1"),
        .package(url: "https://github.com/apple/swift-nio.git", exact: "2.100.0"),
    ],
    targets: [
        // INF-7419: the notification part writes the widget's record from each push, so MikoCrewPush carries it.
        .target(name: "CLibtailscale"),
        .target(name: "MikoCrewPush", dependencies: ["MikoCrewGlance"]),
        .target(name: "MikoCrewGlance"),
        .target(name: "MikoCrewKit", dependencies: [
            "CLibtailscale",
            "MikoCrewPush",
            "MikoCrewGlance",
            .product(name: "X509", package: "swift-certificates"),
            .product(name: "NIOSSH", package: "swift-nio-ssh"),
            .product(name: "NIOCore", package: "swift-nio"),
            .product(name: "NIOPosix", package: "swift-nio"),
        ], resources: [.process("Resources")]),
        // The Mac-side checks' phone identity, kept in memory, shared by the two test targets below.
        .target(name: "PhoneTestIdentity", dependencies: ["MikoCrewKit"], path: "Tests/PhoneTestIdentity"),
        .testTarget(name: "MikoCrewKitTests", dependencies: ["MikoCrewKit", "PhoneTestIdentity", .product(name: "NIOSSH", package: "swift-nio-ssh"), .product(name: "NIOCore", package: "swift-nio"), .product(name: "NIOPosix", package: "swift-nio")], resources: [.copy("Fixtures")]),
        // INF-4326: the weak-link checks, on the Mac beside the simulated devices; the phone gate's weak-link part runs them
        // against its disposable home, and the package's own tests skip them.
        .testTarget(name: "PhoneWeakLinkTests", dependencies: ["MikoCrewKit", "PhoneTestIdentity"]),
    ]
)
