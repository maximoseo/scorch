import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Scorch Android shell.
 * The game draws edge to edge and handles its own safe areas, so Capacitor must
 * not inset the WebView; MainActivity drives immersive fullscreen itself.
 */
const config: CapacitorConfig = {
  appId: 'com.maximoseo.scorch',
  appName: 'Scorch',
  webDir: 'dist',
  backgroundColor: '#070b1d',
  android: {
    adjustMarginsForEdgeToEdge: 'disable',
    allowMixedContent: false,
    backgroundColor: '#070b1d',
  },
};

export default config;
