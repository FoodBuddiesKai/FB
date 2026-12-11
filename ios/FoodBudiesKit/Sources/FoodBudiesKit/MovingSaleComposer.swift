import SwiftUI
import PhotosUI
import UIKit
import ImageIO

/// Mount only on the marketplace list, in the same bottom safe area as the meal cart.
public struct MarketListingBar: View {
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    private let openComposer: () -> Void

    public init(openComposer: @escaping () -> Void) { self.openComposer = openComposer }

    public var body: some View {
        Button(action: openComposer) {
            Label(language.text("发闲置", "List items"), systemImage: "plus")
                .font(.headline)
                .frame(maxWidth: .infinity, minHeight: 44)
                .foregroundStyle(.white)
                .background(Color(red: 0.72, green: 0.21, blue: 0.15), in: RoundedRectangle(cornerRadius: 12))
        }
        .buttonStyle(.plain)
        .padding(.horizontal, 14).padding(.vertical, 6)
    }
}

/// Map the optional JPEG to the photo for this item ID in a single post write.
public struct MovingSaleItem: Identifiable {
    public let id: UUID
    public let name: String
    public let priceCents: Int
    public let jpeg: Data?
}

struct MovingItemDraft: Identifiable {
    let id = UUID()
    var name = ""
    var price = ""
    var jpeg: Data?

    func item(at number: Int) throws -> MovingSaleItem {
        let title = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !title.isEmpty, title.utf16.count <= 100 else {
            throw MovingSaleError.message("请填写第 \(number) 件物品的名称（最多 100 字）。")
        }
        let amount = price.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !amount.isEmpty,
              amount.range(of: #"^[0-9]{1,6}(\.[0-9]{1,2})?$"#, options: .regularExpression) != nil
        else { throw MovingSaleError.message("请填写第 \(number) 件的美元价格，最多两位小数。免费填 0。") }
        let parts = amount.components(separatedBy: ".")
        let pennies = parts.count == 2 ? String((parts[1] + "0").prefix(2)) : "0"
        guard let dollars = Int(parts[0]), let cents = Int(pennies) else {
            throw MovingSaleError.message("请检查第 \(number) 件的价格。")
        }
        return MovingSaleItem(id: id, name: title, priceCents: dollars * 100 + cents, jpeg: jpeg)
    }
}

private enum MovingSaleError: LocalizedError {
    case message(String)
    var errorDescription: String? {
        switch self { case .message(let text): return text }
    }
}

func communityJPEG(from pick: PhotosPickerItem, forReminder: Bool = false) async throws -> Data {
    guard let input = try await pick.loadTransferable(type: Data.self),
          let source = CGImageSourceCreateWithData(input as CFData, nil) else {
        throw MovingSaleError.message("这张照片暂时无法读取，可以重新选。")
    }
    return try compressedCommunityPhoto(forReminder: forReminder) { length in
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: length
        ]
        guard let thumbnail = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
        return UIImage(cgImage: thumbnail)
    }
}

func capturedCommunityJPEG(_ image: UIImage, forReminder: Bool) throws -> Data {
    try compressedCommunityPhoto(forReminder: forReminder) { length in
        let largest = max(image.size.width, image.size.height)
        guard largest > 0 else { return nil }
        let scale = min(1, CGFloat(length) / largest)
        let size = CGSize(width: max(1, round(image.size.width * scale)), height: max(1, round(image.size.height * scale)))
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        return UIGraphicsImageRenderer(size: size, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: size))
        }
    }
}

private func compressedCommunityPhoto(forReminder: Bool, thumbnail: (Int) -> UIImage?) throws -> Data {
    let lengths = forReminder ? [1280, 960, 720, 480] : [1600]
    let qualities: [CGFloat] = forReminder ? [0.82, 0.64, 0.46] : [0.83]
    let byteLimit = forReminder ? 350 * 1024 : 10 * 1024 * 1024
    for length in lengths {
        guard let image = thumbnail(length) else { break }
        for quality in qualities {
            if let jpeg = image.jpegData(compressionQuality: quality), jpeg.count <= byteLimit { return jpeg }
        }
    }
    throw MovingSaleError.message("照片处理失败，可以换一张或先留空。")
}

/// Mount in the existing community content area under the shared campus run header.
/// The host handles uploads and commits one post for all items before onPublished.
public struct MovingSaleComposer: View {
    @State private var rows = [MovingItemDraft()]
    @State private var photos: [PhotosPickerItem] = []
    @State private var busy = false
    @State private var message = ""
    private let publish: ([MovingSaleItem]) async throws -> Void
    private let onPublished: () -> Void
    private let onCancel: () -> Void

    public init(publish: @escaping ([MovingSaleItem]) async throws -> Void,
                onPublished: @escaping () -> Void, onCancel: @escaping () -> Void) {
        self.publish = publish
        self.onPublished = onPublished
        self.onCancel = onCancel
    }

    static func addPhotos(_ data: [Data], to rows: inout [MovingItemDraft]) {
        var emptySlots = rows.indices.filter { rows[$0].jpeg == nil }.makeIterator()
        for image in data {
            if let index = emptySlots.next() { rows[index].jpeg = image }
            else { rows.append(MovingItemDraft(jpeg: image)) }
        }
    }

    public var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 12) {
                HStack {
                    Text("发闲置").font(.headline)
                    Spacer()
                    PhotosPicker(selection: $photos, maxSelectionCount: nil, selectionBehavior: .ordered,
                                 matching: .images) { Label("相册多选", systemImage: "photo.on.rectangle") }
                    .onChange(of: photos) { selection in importGallery(selection) }
                }
                ForEach($rows) { $row in
                    let itemID = row.id
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            TextField("物品名称", text: $row.name)
                            Text("$")
                            TextField("价格", text: $row.price)
                                .keyboardType(.decimalPad).frame(maxWidth: 84)
                                .accessibilityLabel("物品价格（美元）")
                        }.textFieldStyle(.roundedBorder)
                        HStack {
                            ItemPhotoButton(data: row.jpeg) { selected in replacePhoto(selected, for: itemID) }
                            if row.jpeg != nil {
                                Button("移除照片") { clearPhoto(itemID) }.font(.caption)
                            }
                            Spacer()
                            Menu {
                                Button("上移") { moveUp(itemID) }
                                    .disabled(rows.first?.id == itemID)
                                Button("删除物品", role: .destructive) { removeRow(itemID) }
                            } label: { Image(systemName: "ellipsis.circle").frame(width: 44, height: 44) }
                            .accessibilityLabel("管理物品")
                        }
                    }
                    .padding(12)
                    .background(Color(red: 1, green: 0.98, blue: 0.93), in: RoundedRectangle(cornerRadius: 12))
                }
                Button { rows.append(MovingItemDraft()) } label: { Label("添加物品", systemImage: "plus") }
                    .frame(minHeight: 44)
                if !message.isEmpty { Text(message).font(.footnote).foregroundStyle(.secondary) }
                HStack {
                    Button("取消", action: onCancel).frame(minHeight: 44)
                    Spacer()
                    Button("发布 \(rows.count) 件") { submit() }
                        .buttonStyle(.borderedProminent).frame(minHeight: 44)
                }
            }
            .padding(14)
            .disabled(busy)
            .tint(Color(red: 0.72, green: 0.21, blue: 0.15))
        }
    }

    private func clearPhoto(_ id: UUID) {
        if let index = rows.firstIndex(where: { $0.id == id }) { rows[index].jpeg = nil }
    }
    private func removeRow(_ id: UUID) {
        rows.removeAll { $0.id == id }
        if rows.isEmpty { rows.append(MovingItemDraft()) }
    }
    private func moveUp(_ id: UUID) {
        if let i = rows.firstIndex(where: { $0.id == id }), i > 0 { rows.swapAt(i, i - 1) }
    }

    private func importGallery(_ selection: [PhotosPickerItem]) {
        guard !selection.isEmpty, !busy else { return }
        busy = true
        message = "正在读取照片…"
        Task { @MainActor in
            defer { photos = []; busy = false }
            do {
                var images: [Data] = []
                for asset in selection { images.append(try await communityJPEG(from: asset)) }
                Self.addPhotos(images, to: &rows)
                message = ""
            } catch { message = error.localizedDescription }
        }
    }
    private func replacePhoto(_ selected: PhotosPickerItem, for id: UUID) {
        guard !busy else { return }
        busy = true
        message = "正在读取照片…"
        Task { @MainActor in
            defer { busy = false }
            do {
                let jpeg = try await communityJPEG(from: selected)
                guard let i = rows.firstIndex(where: { $0.id == id }) else { return }
                rows[i].jpeg = jpeg
                message = ""
            } catch { message = error.localizedDescription }
        }
    }
    private func submit() {
        guard !busy else { return }
        do {
            let items = try rows.enumerated().map { try $0.element.item(at: $0.offset + 1) }
            busy = true
            message = "正在发布…"
            Task { @MainActor in
                defer { busy = false }
                do { try await publish(items); message = ""; onPublished() }
                catch { message = error.localizedDescription }
            }
        } catch { message = error.localizedDescription }
    }
}

private struct ItemPhotoButton: View {
    let data: Data?
    let picked: (PhotosPickerItem) -> Void
    @State private var selection: PhotosPickerItem?

    var body: some View {
        PhotosPicker(selection: $selection, matching: .images) {
            HStack {
                if let data, let image = UIImage(data: data) {
                    Image(uiImage: image).resizable().scaledToFill()
                        .frame(width: 48, height: 48).clipShape(RoundedRectangle(cornerRadius: 6))
                    Text("换照片")
                } else { Label("照片（选填）", systemImage: "photo") }
            }.font(.subheadline).frame(minHeight: 44)
        }
        .onChange(of: selection) { item in
            guard let item else { return }
            selection = nil
            picked(item)
        }
    }
}
