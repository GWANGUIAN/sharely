interface ImportMetaEnv {
  readonly VITE_RELAY?: string;
  readonly VITE_RELAY_AUDIENCE?: string;
}

interface Window {
  readonly sharelyNative?: import("./native/native.ts").NativePort;
}
