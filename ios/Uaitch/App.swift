import SwiftUI
import UserNotifications
import WebKit

let site = URL(string: "https://hjmf6747.github.io/uaitch/")!

@main
struct UaitchApp: App {
    var body: some Scene {
        WindowGroup { Tela().ignoresSafeArea().background(Color("Fundo").ignoresSafeArea()) }
    }
}

struct Tela: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> TelaController { TelaController() }
    func updateUIViewController(_ controller: TelaController, context: Context) {}
}

final class TelaController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, WKScriptMessageHandlerWithReply, UNUserNotificationCenterDelegate {
    private var web: WKWebView!
    private let aviso = UIStackView()
    private var baixados: [ObjectIdentifier: URL] = [:]

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(named: "Fundo")
        UNUserNotificationCenter.current().delegate = self

        let conf = WKWebViewConfiguration()
        // Só o site do app roda aqui dentro. É isso que libera o uso sem internet.
        conf.limitsNavigationsToAppBoundDomains = true
        conf.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "avisos")
        web = WKWebView(frame: view.bounds, configuration: conf)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.navigationDelegate = self
        web.uiDelegate = self
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.contentInsetAdjustmentBehavior = .never
        view.addSubview(web)
        montaAviso()
        web.load(URLRequest(url: site))
    }

    // MARK: Sem internet na primeira vez

    private func montaAviso() {
        let texto = UILabel()
        texto.text = "Num consegui abrir. Confira a internet e tente de novo."
        texto.font = .preferredFont(forTextStyle: .body)
        texto.adjustsFontForContentSizeCategory = true
        texto.numberOfLines = 0
        texto.textAlignment = .center
        let botao = UIButton(configuration: .filled(), primaryAction: UIAction(title: "Tentar de novo") { [weak self] _ in
            self?.aviso.isHidden = true
            self?.web.load(URLRequest(url: site))
        })
        aviso.addArrangedSubview(texto)
        aviso.addArrangedSubview(botao)
        aviso.axis = .vertical
        aviso.spacing = 16
        aviso.isHidden = true
        aviso.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(aviso)
        NSLayoutConstraint.activate([
            aviso.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            aviso.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 32),
            aviso.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -32),
        ])
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        // Link aberto fora e arquivo baixado também passam por aqui: só avisa se a tela ficou vazia.
        if webView.url == nil || webView.backForwardList.currentItem == nil { aviso.isHidden = false }
    }

    // O iPhone fechou a página por falta de memória.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.load(URLRequest(url: site)) }

    // MARK: Links

    private func abreFora(_ url: URL?) {
        guard let url, url.scheme == "https" else { return }
        UIApplication.shared.open(url)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if action.shouldPerformDownload { return decisionHandler(.download) }
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if url.scheme == "https", url.host == site.host, url.path.hasPrefix("/uaitch") { return decisionHandler(.allow) }
        if url.absoluteString == "about:blank" { return decisionHandler(.allow) }
        if action.navigationType == .linkActivated { abreFora(url) }
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        abreFora(action.request.url)
        return nil
    }

    // MARK: Perguntas da página

    private func pergunta(_ texto: String, _ botoes: [UIAlertAction]) {
        let caixa = UIAlertController(title: nil, message: texto, preferredStyle: .alert)
        botoes.forEach(caixa.addAction)
        (presentedViewController ?? self).present(caixa, animated: true)
    }

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        pergunta(message, [UIAlertAction(title: "OK", style: .default) { _ in completionHandler() }])
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        pergunta(message, [
            UIAlertAction(title: "Cancelar", style: .cancel) { _ in completionHandler(false) },
            UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) },
        ])
    }

    // MARK: Guardar cópia e calendário

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }

    func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String, completionHandler: @escaping (URL?) -> Void) {
        let pasta = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try? FileManager.default.createDirectory(at: pasta, withIntermediateDirectories: true)
        let destino = pasta.appendingPathComponent((suggestedFilename as NSString).lastPathComponent)
        baixados[ObjectIdentifier(download)] = destino
        completionHandler(destino)
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let arquivo = baixados.removeValue(forKey: ObjectIdentifier(download)) else { return }
        present(UIActivityViewController(activityItems: [arquivo], applicationActivities: nil), animated: true)
    }

    // MARK: Avisos de episódio
    // A página manda a lista inteira a cada mudança, e o iPhone avisa mesmo com o app fechado.

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.host == site.host, let corpo = message.body as? [String: Any] else {
            return replyHandler(nil, "recusado")
        }
        let central = UNUserNotificationCenter.current()
        if corpo["pedir"] as? Bool == true {
            central.requestAuthorization(options: [.alert, .sound]) { ok, _ in DispatchQueue.main.async { replyHandler(ok, nil) } }
            return
        }
        guard let lista = corpo["lista"] as? [[String: Any]] else { return replyHandler(nil, "formato") }
        central.removeAllPendingNotificationRequests()
        // O iPhone aceita 64 avisos marcados: ficam os mais próximos.
        let avisos = lista.compactMap { x -> (Date, String, String, String)? in
            guard let hora = x["at"] as? Double, let chave = x["key"] as? String, let titulo = x["title"] as? String, let texto = x["text"] as? String else { return nil }
            let data = Date(timeIntervalSince1970: hora / 1000)
            return data > Date() ? (data, chave, titulo, texto) : nil
        }.sorted { $0.0 < $1.0 }.prefix(60)
        for (data, chave, titulo, texto) in avisos {
            let conteudo = UNMutableNotificationContent()
            conteudo.title = titulo
            conteudo.body = texto
            conteudo.sound = .default
            let partes = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: data)
            central.add(UNNotificationRequest(identifier: chave, content: conteudo, trigger: UNCalendarNotificationTrigger(dateMatching: partes, repeats: false)))
        }
        replyHandler(avisos.count, nil)
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .sound])
    }
}
