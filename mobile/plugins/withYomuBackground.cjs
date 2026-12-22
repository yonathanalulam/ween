const { withAppDelegate, withInfoPlist } = require('expo/config-plugins');
module.exports = function withYomuBackground(config) {
  config = withInfoPlist(config, config => {
    config.modResults.NSAppTransportSecurity = { NSAllowsArbitraryLoads: false };
    config.modResults.UIFileSharingEnabled = false;
    config.modResults.ITSAppUsesNonExemptEncryption = false;
    return config;
  });
  return withAppDelegate(config, config => {
    if (config.modResults.language !== 'swift') throw new Error('Yomu requires the Swift Expo AppDelegate.');
    let code = config.modResults.contents;
    if (!code.includes('import YomuNative')) code = 'import YomuNative\n' + code;
    if (!code.includes('// Yomu background URLSession ownership')) {
      const marker = /((?:public )?class AppDelegate[^\{]*\{)/;
      if (!marker.test(code)) throw new Error('Could not locate the Expo AppDelegate class.');
      code = code.replace(marker, `$1
  // Yomu background URLSession ownership: bypass unrelated Expo file-system
  // subscribers so only this session owner acknowledges completed events.
  public override func application(_ application: UIApplication,
    handleEventsForBackgroundURLSession identifier: String,
    completionHandler: @escaping () -> Void) {
    if YomuDownloads.owns(identifier) {
      YomuDownloads.shared.handleEvents(identifier, completion: completionHandler)
    } else {
      super.application(application, handleEventsForBackgroundURLSession: identifier,
        completionHandler: completionHandler)
    }
  }
`);
    }
    config.modResults.contents = code;
    return config;
  });
};
