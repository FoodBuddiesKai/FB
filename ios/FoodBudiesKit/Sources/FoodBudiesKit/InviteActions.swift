import SwiftUI
import UIKit
import CoreImage
import CoreImage.CIFilterBuiltins

public struct CampusInvite {
    public let destination: URL
    public let message: String

    /// openRunURL is the host's production or explicitly configured test route.
    /// day is the Chicago service day returned for the open run.
    public init?(openRunURL: URL, runID: String, day: String, message: String) {
        guard var parts = URLComponents(url: openRunURL, resolvingAgainstBaseURL: false),
              parts.scheme?.lowercased() == "https", let host = parts.host, !host.isEmpty,
              parts.user == nil, parts.password == nil, !runID.isEmpty,
              day.range(of: #"^[0-9]{4}-[0-9]{2}-[0-9]{2}$"#, options: .regularExpression) != nil
        else { return nil }
        parts.fragment = nil
        parts.queryItems = [URLQueryItem(name: "run", value: runID), URLQueryItem(name: "day", value: day)]
        guard let url = parts.url else { return nil }
        self.destination = url
        self.message = message
    }

    /// Bind this to an explicit copy action and show the copy confirmation in the host sheet.
    @MainActor public func copyLink() {
        UIPasteboard.general.string = destination.absoluteString
    }

    /// Returns a high-resolution code with a four-module light quiet zone.
    public func qrImage() -> UIImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(destination.absoluteString.utf8)
        filter.correctionLevel = "M"
        guard let symbol = filter.outputImage else { return nil }
        let canvas = symbol.extent.insetBy(dx: -4, dy: -4)
        let white = CIImage(color: CIColor(red: 1, green: 1, blue: 1)).cropped(to: canvas)
        let scaled = symbol.composited(over: white)
            .transformed(by: CGAffineTransform(scaleX: 8, y: 8))
        guard let image = CIContext().createCGImage(scaled, from: scaled.extent) else { return nil }
        return UIImage(cgImage: image)
    }
}

/// Present with .sheet after an explicit tap in the invite panel. The OS decides
/// which installed destinations are available and handles the user's send/cancel action.
public struct SystemInviteSheet: UIViewControllerRepresentable {
    public let invite: CampusInvite
    public let onFinish: (Bool) -> Void

    public init(invite: CampusInvite, onFinish: @escaping (Bool) -> Void = { _ in }) {
        self.invite = invite
        self.onFinish = onFinish
    }

    public func makeUIViewController(context: Context) -> UIActivityViewController {
        let controller = UIActivityViewController(activityItems: [invite.message, invite.destination],
                                                  applicationActivities: nil)
        controller.completionWithItemsHandler = { _, completed, _, _ in
            onFinish(completed)
        }
        return controller
    }

    public func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}
