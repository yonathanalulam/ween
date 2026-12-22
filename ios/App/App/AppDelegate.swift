import UIKit
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Override point for customization after application launch.
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ application: UIApplication,
                     configurationForConnecting connectingSceneSession: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration",
                                          sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}

// This bridge only exists in the bundled app, never on source websites.
final class WeenViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(WeenDevicePlugin())
        webView?.isOpaque = false
        webView?.backgroundColor = UIColor(red: 0.094, green: 0.122, blue: 0.106, alpha: 1)
        webView?.scrollView.contentInsetAdjustmentBehavior = .never
    }
}

@objc(WeenDevicePlugin)
final class WeenDevicePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "WeenDevicePlugin"
    let jsName = "WeenDevice"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "reading", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "storage", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "fullscreen", returnType: CAPPluginReturnPromise)
    ]

    @objc func reading(_ call: CAPPluginCall) {
        let active = call.getBool("active") ?? false
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = active
            call.resolve()
        }
    }

    @objc func storage(_ call: CAPPluginCall) {
        do {
            let home = URL(fileURLWithPath: NSHomeDirectory())
            let values = try home.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey])
            call.resolve(["available": values.volumeAvailableCapacityForImportantUsage ?? 0])
        } catch {
            call.reject("Device storage information is unavailable.")
        }
    }

    @objc func fullscreen(_ call: CAPPluginCall) {
        let active = call.getBool("active") ?? false
        DispatchQueue.main.async {
            if let controller = self.bridge?.viewController as? CAPBridgeViewController {
                controller.isStatusBarVisible = !active
                controller.setNeedsStatusBarAppearanceUpdate()
            }
            call.resolve()
        }
    }
}
