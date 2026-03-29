import pluginCSS from '@terrazzo/plugin-css';

/** @type {import("@terrazzo/cli").Config} */
export default {
  tokens: ['./tokens/tokens.json'],
  outDir: './tokens/build/',
  plugins: [
    pluginCSS({
      filename: 'tokens.css',
    }),
  ],
};
