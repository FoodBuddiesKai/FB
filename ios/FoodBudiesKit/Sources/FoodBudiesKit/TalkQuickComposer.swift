import SwiftUI
import UIKit
import AVFoundation

/// Keep one draft per service day and run in the host so switching tabs preserves it.
public struct TalkPostDraft: Equatable {
    public var text: String
    public var jpeg: Data?

    public init(text: String = "", jpeg: Data? = nil) {
        self.text = text
        self.jpeg = jpeg
    }

    mutating func appendDictation(_ value: String, language: MealLanguage) {
        let transcript = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !transcript.isEmpty else { return }
        if language == .english, let last = text.last, !last.isWhitespace { text += " " }
        text += transcript
    }

    var hasContent: Bool {
        !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || jpeg?.isEmpty == false
    }
}

/// Mount in the community feed's bottom safe area. Each send creates one commentable post.
@MainActor
public struct TalkQuickComposer: View {
    @Binding private var draft: TalkPostDraft
    private let publish: (TalkPostDraft) async throws -> Void

    public init(draft: Binding<TalkPostDraft>, publish: @escaping (TalkPostDraft) async throws -> Void) {
        _draft = draft
        self.publish = publish
    }

    public var body: some View { ChatInputBar(draft: $draft, isTalk: true, publish: publish) }
}

/// Ordinary messages in the reminder hall use their own host-owned draft and send action.
@MainActor
public struct ReminderMessageComposer: View {
    @Binding private var draft: TalkPostDraft
    private let send: (TalkPostDraft) async throws -> Void

    public init(draft: Binding<TalkPostDraft>, send: @escaping (TalkPostDraft) async throws -> Void) {
        _draft = draft
        self.send = send
    }

    public var body: some View { ChatInputBar(draft: $draft, isTalk: false, publish: send) }
}

@MainActor
private struct ChatInputBar: View {
    @Binding var draft: TalkPostDraft
    let isTalk: Bool
    let publish: (TalkPostDraft) async throws -> Void
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    @Environment(\.scenePhase) private var scenePhase
    @StateObject private var dictation = TalkDictation()
    @State private var busy = false
    @State private var error = ""
    @State private var voiceMode = false
    @State private var pressing = false
    @State private var emojiOpen = false
    @FocusState private var fieldFocused: Bool

    init(draft: Binding<TalkPostDraft>, isTalk: Bool, publish: @escaping (TalkPostDraft) async throws -> Void) {
        _draft = draft
        self.isTalk = isTalk
        self.publish = publish
    }

    private let accent = Color(red: 0.72, green: 0.21, blue: 0.15)
    private let paper = Color(red: 1, green: 0.98, blue: 0.94)
    private let line = Color(red: 0.84, green: 0.79, blue: 0.69)
    private let emojis = ["😊", "❤️", "👍", "🍚", "🎉", "👋"]

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if let data = draft.jpeg, let image = UIImage(data: data) {
                HStack {
                    Image(uiImage: image).resizable().scaledToFill()
                        .frame(width: 60, height: 60).clipShape(RoundedRectangle(cornerRadius: 8))
                        .accessibilityLabel(language.text("待发照片", "Selected photo"))
                    Button { draft.jpeg = nil } label: { icon("xmark.circle") }
                        .accessibilityLabel(language.text("移除照片", "Remove photo"))
                }
            }
            if emojiOpen {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 0) {
                        ForEach(emojis, id: \.self) { emoji in
                            Button {
                                draft.text += emoji
                                emojiOpen = false
                                fieldFocused = true
                            } label: { Text(emoji).font(.title3).frame(width: 44, height: 44) }
                        }
                    }
                }
            }
            HStack(spacing: 2) {
                if isTalk {
                    Button {
                        dictation.cancel()
                        dictation.feedback = ""
                        error = ""
                        pressing = false
                        voiceMode.toggle()
                        emojiOpen = false
                        fieldFocused = !voiceMode
                    } label: { icon(voiceMode ? "keyboard" : "waveform.circle") }
                        .accessibilityLabel(language.text(voiceMode ? "切换键盘" : "切换语音", voiceMode ? "Type" : "Use voice"))
                }
                HStack(spacing: 0) {
                    if voiceMode {
                        holdToTalk
                    } else {
                        TextField(isTalk ? language.text("说点什么…", "Say something…") : language.text("写消息…", "Message…"),
                                  text: $draft.text, axis: .vertical)
                            .focused($fieldFocused).lineLimit(1...4)
                            .padding(.leading, 10).padding(.trailing, 4).padding(.vertical, 7)
                            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                    }
                    if isTalk && draft.hasContent && !voiceMode { sendButton }
                }
                .background(paper, in: RoundedRectangle(cornerRadius: 13))
                .overlay { RoundedRectangle(cornerRadius: 13).strokeBorder(line).allowsHitTesting(false) }

                if isTalk {
                    Button {
                        dictation.cancel()
                        dictation.feedback = ""
                        voiceMode = false
                        emojiOpen.toggle()
                        fieldFocused = false
                    } label: { icon("face.smiling") }
                        .accessibilityLabel(language.text("表情", "Emoji"))
                        .disabled(dictation.phase != .idle)
                } else {
                    sendButton
                }
                ChatPhotoButton(language: language, forReminder: !isTalk, onError: { error = $0 }) { load in
                    guard !busy else { return }
                    busy = true
                    error = ""
                    Task { @MainActor in
                        defer { busy = false }
                        do {
                            draft.jpeg = try await load()
                            voiceMode = false
                            emojiOpen = false
                        } catch {
                            self.error = language.text("照片读取失败，请重选。", "Couldn’t read that photo. Try again.")
                        }
                    }
                }
                .disabled(dictation.phase != .idle)
            }
            if !error.isEmpty { Text(error).font(.caption).foregroundStyle(.secondary) }
        }
        .buttonStyle(.plain).foregroundStyle(.primary).disabled(busy)
        .padding(.horizontal, 8).padding(.vertical, 4)
        .onDisappear { stopTransients() }
        .onReceive(NotificationCenter.default.publisher(for: AVAudioSession.interruptionNotification)) { notification in
            if let number = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? NSNumber,
               number.uintValue == AVAudioSession.InterruptionType.began.rawValue { stopTransients() }
        }
        .onChange(of: scenePhase) { if $0 == .background { stopTransients() } }
        .onChange(of: language) { _ in stopTransients() }
        .onChange(of: dictation.feedback) { message in
            if !message.isEmpty { error = message; voiceMode = false; fieldFocused = true }
        }
    }

    private func icon(_ name: String) -> some View {
        Image(systemName: name).font(.system(size: 23, weight: .medium))
            .frame(width: 44, height: 44).contentShape(Rectangle())
    }

    private var sendButton: some View {
        Button(action: submit) {
            icon("arrow.up.circle.fill").foregroundStyle(draft.hasContent ? accent : Color.secondary.opacity(0.65))
        }
        .disabled(!draft.hasContent)
        .accessibilityLabel(language.text("发送", "Send"))
    }

    private var holdToTalk: some View {
        let listening = dictation.phase == .listening
        let title = listening ? language.text("松开转文字", "Release to convert")
            : (dictation.phase == .finishing ? language.text("正在转文字…", "Transcribing…") : language.text("按住转文字", "Hold to convert to text"))
        return Text(title).font(.subheadline).lineLimit(1).minimumScaleFactor(0.78)
            .frame(maxWidth: .infinity, minHeight: 44)
            .contentShape(Rectangle())
            .gesture(DragGesture(minimumDistance: 0)
                .onChanged { _ in
                    guard !pressing else { return }
                    pressing = true
                    startDictation()
                }
                .onEnded { value in
                    pressing = false
                    if value.translation.height < -45 { dictation.cancel() }
                    else { dictation.end(language: language) }
                })
            .accessibilityAddTraits(.isButton)
            .accessibilityLabel(language.text(listening ? "结束并转成文字" : "开始语音输入", listening ? "Finish dictation" : "Start dictation"))
            .accessibilityAction {
                if dictation.phase == .idle { startDictation() } else { dictation.end(language: language) }
            }
    }

    private func startDictation() {
        error = ""
        dictation.begin(language: language) { transcript in
            draft.appendDictation(transcript, language: language)
            voiceMode = false
            fieldFocused = true
        }
    }

    private func stopTransients() {
        dictation.cancel()
        dictation.feedback = ""
        pressing = false
        voiceMode = false
        emojiOpen = false
    }

    private func submit() {
        guard !busy && draft.hasContent else { return }
        let original = draft
        let text = original.text.trimmingCharacters(in: .whitespacesAndNewlines)
        let limit = isTalk ? 1000 : 300
        guard text.utf16.count <= limit else {
            error = language.text("文字最多 \(limit) 字。", "Use up to \(limit) characters.")
            return
        }
        busy = true
        error = ""
        emojiOpen = false
        Task { @MainActor in
            defer { busy = false }
            do {
                try await publish(TalkPostDraft(text: text, jpeg: original.jpeg))
                if draft == original { draft = TalkPostDraft() }
            } catch {
                self.error = language.text("发送失败，再试一次。", "Couldn’t send. Try again.")
            }
        }
    }
}
