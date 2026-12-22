import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.ween.reader",
  appName: "Ween",
  webDir: "dist-ios",
  ios: {
    contentInset: "never",
    preferredContentMode: "mobile",
    backgroundColor: "#181f1b",
    webContentsDebuggingEnabled: false,
    allowsLinkPreview: false,
  },
  // Ship the interface in the binary. Never point this at a remote website.
  server: { hostname: "localhost", iosScheme: "capacitor" },
  plugins: {
    CapacitorHttp: { enabled: false },
    SplashScreen: { launchAutoHide: true },
  },
};
export default config;
