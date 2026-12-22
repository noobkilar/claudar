export default {
  framework: '@storybook/html-vite',
  stories: ['../stories/**/*.stories.js'],
  core: { disableTelemetry: true, disableWhatsNewNotifications: true },
  // The components and their styles live in ../web, outside this folder.
  viteFinal: (config) => ({ ...config, server: { ...config.server, fs: { ...config.server?.fs, allow: ['..'] } } }),
};
