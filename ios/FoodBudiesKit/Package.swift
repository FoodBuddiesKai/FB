// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "FoodBudiesKit",
    platforms: [.iOS(.v16)],
    products: [.library(name: "FoodBudiesKit", targets: ["FoodBudiesKit"])],
    targets: [
        .target(name: "FoodBudiesKit", resources: [.process("Resources")]),
        .testTarget(name: "FoodBudiesKitTests", dependencies: ["FoodBudiesKit"])
    ]
)
