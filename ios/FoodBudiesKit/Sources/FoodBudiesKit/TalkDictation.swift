import AVFoundation
import Speech
import SwiftUI

/// Captures only during a user-started hold. Final and partial results feed the draft, never the post API.
@MainActor
final class TalkDictation: ObservableObject {
    enum Phase: Equatable { case idle, preparing, listening, finishing }
    @Published private(set) var phase: Phase = .idle
    @Published var feedback = ""

    private var active: UUID?
    private var recognizer: SFSpeechRecognizer?
    private var engine: AVAudioEngine?
    private var task: SFSpeechRecognitionTask?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var timeout: Task<Void, Never>?
    private var ownsSession = false
    private var hasTap = false
    private var best = ""
    private var apply: ((String) -> Void)?

    func begin(language: MealLanguage, onText: @escaping (String) -> Void) {
        guard phase == .idle else { return }
        feedback = ""
        let id = UUID()
        active = id
        phase = .preparing
        apply = onText
        let denied = language.text("请用键盘上的麦克风听写。", "Use the microphone on your keyboard.")
        guard Bundle.main.object(forInfoDictionaryKey: "NSMicrophoneUsageDescription") != nil,
              Bundle.main.object(forInfoDictionaryKey: "NSSpeechRecognitionUsageDescription") != nil else {
            finish(id, message: denied)
            return
        }
        Task { @MainActor in
            let speechAllowed = await withCheckedContinuation { continuation in
                SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0 == .authorized) }
            }
            guard active == id else { return }
            guard speechAllowed else { finish(id, message: denied); return }
            let micAllowed = await withCheckedContinuation { continuation in
                AVAudioSession.sharedInstance().requestRecordPermission { continuation.resume(returning: $0) }
            }
            guard active == id else { return }
            guard micAllowed else { finish(id, message: denied); return }
            guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: language == .chinese ? "zh-CN" : "en-US")),
                  recognizer.isAvailable else { finish(id, message: denied); return }

            self.recognizer = recognizer
            do {
                let session = AVAudioSession.sharedInstance()
                try session.setCategory(.record, mode: .measurement)
                try session.setActive(true)
                ownsSession = true
                let audio = AVAudioEngine()
                engine = audio
                let node = audio.inputNode
                let format = node.outputFormat(forBus: 0)
                guard format.sampleRate > 0 && format.channelCount > 0 else {
                    finish(id, message: denied)
                    return
                }
                let bufferRequest = SFSpeechAudioBufferRecognitionRequest()
                request = bufferRequest
                bufferRequest.shouldReportPartialResults = true
                bufferRequest.requiresOnDeviceRecognition = recognizer.supportsOnDeviceRecognition
                node.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in
                    bufferRequest.append(buffer)
                }
                hasTap = true
                audio.prepare()
                try audio.start()
                phase = .listening
                task = recognizer.recognitionTask(with: bufferRequest) { [weak self] result, error in
                    let text = result?.bestTranscription.formattedString
                    let final = result?.isFinal == true
                    Task { @MainActor in
                        guard let self, self.active == id else { return }
                        if let text, !text.isEmpty { self.best = text }
                        if final || error != nil {
                            self.finish(id, message: self.best.isEmpty ? language.text("没听清，请再试一次。", "No speech heard. Try again.") : "")
                        }
                    }
                }
            } catch {
                finish(id, message: denied)
            }
        }
    }

    func end(language: MealLanguage) {
        guard let id = active else { return }
        if phase == .preparing {
            cancel()
            return
        }
        guard phase == .listening else { return }
        phase = .finishing
        stopMicrophone()
        request?.endAudio()
        timeout = Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 1_500_000_000)
            guard !Task.isCancelled, let self, self.active == id else { return }
            self.finish(id, message: self.best.isEmpty ? language.text("没听清，请再试一次。", "No speech heard. Try again.") : "")
        }
    }

    func cancel() {
        active = nil
        apply = nil
        best = ""
        timeout?.cancel()
        timeout = nil
        stopMicrophone()
        task?.cancel()
        request = nil
        task = nil
        recognizer = nil
        phase = .idle
    }

    private func stopMicrophone() {
        engine?.stop()
        if hasTap { engine?.inputNode.removeTap(onBus: 0); hasTap = false }
        engine = nil
        if ownsSession {
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
            ownsSession = false
        }
    }

    private func finish(_ id: UUID, message: String) {
        guard active == id else { return }
        let commit = apply
        let transcript = best
        cancel()
        if !transcript.isEmpty { commit?(transcript) }
        feedback = message
    }
}
