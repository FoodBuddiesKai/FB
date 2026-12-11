import AVFoundation
import PhotosUI
import SwiftUI
import UIKit

@MainActor
struct ChatPhotoButton: View {
    let language: MealLanguage
    let forReminder: Bool
    let onError: (String) -> Void
    let load: (@escaping () async throws -> Data) -> Void
    @State private var sourceMenu = false
    @State private var showLibrary = false
    @State private var showCamera = false
    @State private var selected: PhotosPickerItem?

    init(language: MealLanguage, forReminder: Bool, onError: @escaping (String) -> Void,
         load: @escaping (@escaping () async throws -> Data) -> Void) {
        self.language = language
        self.forReminder = forReminder
        self.onError = onError
        self.load = load
    }

    private var canTakePhoto: Bool {
        UIImagePickerController.isSourceTypeAvailable(.camera)
            && Bundle.main.object(forInfoDictionaryKey: "NSCameraUsageDescription") != nil
    }

    var body: some View {
        Button { sourceMenu = true } label: {
            Image(systemName: "camera").font(.system(size: 23, weight: .medium))
                .frame(width: 44, height: 44).contentShape(Rectangle())
        }
        .accessibilityLabel(language.text("添加照片", "Add photo"))
        .confirmationDialog(language.text("添加照片", "Add photo"), isPresented: $sourceMenu) {
            if canTakePhoto {
                Button(language.text("拍照", "Take photo"), action: openCamera)
            }
            Button(language.text("从相册选择", "Choose from library")) { showLibrary = true }
            Button(language.text("取消", "Cancel"), role: .cancel) { }
        }
        .photosPicker(isPresented: $showLibrary, selection: $selected, matching: .images)
        .onChange(of: selected) { item in
            guard let item else { return }
            selected = nil
            load { try await communityJPEG(from: item, forReminder: forReminder) }
        }
        .fullScreenCover(isPresented: $showCamera) {
            ChatCamera { image in
                showCamera = false
                if let image { load { try capturedCommunityJPEG(image, forReminder: forReminder) } }
            }.ignoresSafeArea()
        }
    }

    private func openCamera() {
        guard canTakePhoto else { return }
        Task { @MainActor in
            let granted = await AVCaptureDevice.requestAccess(for: .video)
            if granted {
                showCamera = true
            } else {
                onError(language.text("相机未获授权，可从相册选图。", "Camera access is off. Choose a photo from your library."))
            }
        }
    }
}

private struct ChatCamera: UIViewControllerRepresentable {
    let finish: (UIImage?) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(finish: finish) }

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let camera = UIImagePickerController()
        camera.sourceType = .camera
        camera.delegate = context.coordinator
        return camera
    }

    func updateUIViewController(_ controller: UIImagePickerController, context: Context) { }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let finish: (UIImage?) -> Void
        init(finish: @escaping (UIImage?) -> Void) { self.finish = finish }
        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { finish(nil) }
        func imagePickerController(_ picker: UIImagePickerController,
                                   didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            finish(info[.originalImage] as? UIImage)
        }
    }
}
