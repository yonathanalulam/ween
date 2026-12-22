const { withAppDelegate, withInfoPlist, withPodfile } = require('expo/config-plugins');
module.exports = function withYomuBackground(config) {
  config = withPodfile(config, config => {
    if (!config.modResults.contents.includes("pod 'PLzmaSDK/Swift'")) {
      if (!config.modResults.contents.includes('use_expo_modules!')) throw new Error('Could not locate the Expo CocoaPods target.');
      config.modResults.contents = config.modResults.contents.replace('use_expo_modules!', `use_expo_modules!\n  pod 'PLzmaSDK/Swift', :git => 'https://github.com/OlehKulykov/PLzmaSDK.git', :commit => '85e47662833ef0e368ba5323becd32d3427aa0c9'`);
    }
    if (!config.modResults.contents.includes('# Yomu CocoaPods conformance compatibility')) {
      const hook = 'post_install do |installer|';
      if (!config.modResults.contents.includes(hook)) throw new Error('Could not locate the CocoaPods post-install hook.');
      config.modResults.contents = config.modResults.contents.replace(hook, `${hook}
    # Yomu CocoaPods conformance compatibility: C and Swift declarations share
    # one module here. @retroactive is appropriate only in the separate SPM module.
    yomu_plzma = File.join(installer.sandbox.root.to_s, 'PLzmaSDK', 'swift', 'Types.swift')
    if File.exist?(yomu_plzma)
      File.chmod(0644, yomu_plzma)
      File.write(yomu_plzma, File.read(yomu_plzma).gsub('@retroactive ', ''))
    end
`);
    }
    return config;
  });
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
