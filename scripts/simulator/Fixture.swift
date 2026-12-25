import SwiftUI
import WebKit

@main
struct AuditFixture: App {
    @State private var status = "Loading"

    var body: some Scene {
        WindowGroup {
            VStack(spacing: 0) {
                Text(status).font(.caption).lineLimit(1).accessibilityIdentifier("audit-status")
                FixtureView(status: $status)
            }
        }
    }
}

struct FixtureView: UIViewRepresentable {
    @Binding var status: String

    final class Reporter: NSObject, WKScriptMessageHandler {
        var status: Binding<String>
        init(status: Binding<String>) { self.status = status }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            status.wrappedValue = message.body as? String ?? "FAIL Invalid test message"
        }
    }

    func makeCoordinator() -> Reporter { Reporter(status: $status) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        let controller = config.userContentController
        controller.add(context.coordinator, contentWorld: .defaultClient, name: "audit")
        for name in ["content", "audit"] {
            let file = Bundle.main.url(forResource: name, withExtension: "js")!
            let source = try! String(contentsOf: file, encoding: .utf8)
            controller.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentEnd,
                                                  forMainFrameOnly: true, in: .defaultClient))
        }

        // The base URL supplies the origin check only. Never navigate to a live page.
        let web = WKWebView(frame: .zero, configuration: config)
        web.scrollView.contentInsetAdjustmentBehavior = .never
        let fixture = """
        <!doctype html>
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <body></body>
        """
        let page = URLRequest(url: URL(string: "https://www.instagram.com/")!)
        web.loadSimulatedRequest(page, responseHTML: fixture)
        return web
    }

    func updateUIView(_ view: WKWebView, context: Context) {}
}
