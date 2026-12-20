/**
 * Lightweight Capacitor mobile shell reference configuration for Android & iOS builds.
 * Typed structurally without importing `@capacitor/cli` so standard web builds
 * and `tsc --noEmit` remain zero-dependency until native wrappers are initialized.
 */
export interface CapacitorReferenceConfig {
  appId: string;
  appName: string;
  webDir: string;
  bundledWebRuntime?: boolean;
  server?: {
    androidScheme?: 'https' | 'http';
  };
  ios?: {
    contentInset?: 'automatic' | 'scrollableAxes' | 'never' | 'always';
    backgroundColor?: string;
  };
  android?: {
    backgroundColor?: string;
  };
  plugins?: {
    Keyboard?: {
      resize?: 'body' | 'ionic' | 'native' | 'none';
      resizeOnFullScreen?: boolean;
    };
    SplashScreen?: {
      backgroundColor?: string;
      showSpinner?: boolean;
    };
  };
}

const config: CapacitorReferenceConfig = {
  appId: 'com.unknown.social',
  appName: 'UNKNOWN',
  webDir: 'dist',
  bundledWebRuntime: false,
  server: {
    androidScheme: 'https',
  },
  ios: {
    contentInset: 'never',
    backgroundColor: '#FAF9F6',
  },
  android: {
    backgroundColor: '#FAF9F6',
  },
  plugins: {
    Keyboard: {
      resize: 'body',
      resizeOnFullScreen: true,
    },
    SplashScreen: {
      backgroundColor: '#FAF9F6',
      showSpinner: false,
    },
  },
};

export default config;
