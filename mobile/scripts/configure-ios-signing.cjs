// Run only in the disposable signing job, after Expo prebuild and pod install.
const fs = require('node:fs');
const path = require('node:path');
const xcode = require('xcode');

function configure(projectPath, { team, bundle, profile }) {
  if (!/^[A-Z0-9]{10}$/.test(team || '')) throw new Error('Invalid Apple team ID');
  if (!/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+){2,}$/.test(bundle || '')) throw new Error('Invalid bundle ID');
  if (!/^[A-Fa-f0-9-]{36}$/.test(profile || '')) throw new Error('Invalid profile UUID');
  const project = xcode.project(projectPath);
  project.parseSync();
  const targets = Object.values(project.pbxNativeTargetSection()).filter(t =>
    typeof t === 'object' && String(t.productType).replaceAll('"', '') === 'com.apple.product-type.application');
  if (targets.length !== 1) throw new Error('Expected exactly one app target');
  const list = project.pbxXCConfigurationList()[targets[0].buildConfigurationList];
  const configs = project.pbxXCBuildConfigurationSection();
  for (const ref of list.buildConfigurations) {
    const settings = configs[ref.value].buildSettings;
    settings.CODE_SIGN_STYLE = 'Manual';
    settings.DEVELOPMENT_TEAM = team;
    settings.CODE_SIGN_IDENTITY = '"Apple Distribution"';
    settings['"CODE_SIGN_IDENTITY[sdk=iphoneos*]"'] = '"Apple Distribution"';
    settings.PROVISIONING_PROFILE_SPECIFIER = `"${profile}"`;
    settings.PRODUCT_BUNDLE_IDENTIFIER = bundle;
  }
  fs.writeFileSync(projectPath, project.writeSync());
}
module.exports = { configure };
if (require.main === module) {
  configure(path.resolve(__dirname, '../ios/Ween.xcodeproj/project.pbxproj'), {
    team: process.env.APPLE_TEAM_ID,
    bundle: process.env.BUNDLE_ID,
    profile: process.env.PROFILE_UUID,
  });
}
