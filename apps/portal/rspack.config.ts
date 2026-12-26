import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from '@rspack/cli'
import { rspack } from '@rspack/core'

const dev = process.env.NODE_ENV !== 'production'
const root = path.dirname(fileURLToPath(import.meta.url))
const targets = ['chrome >= 90', 'edge >= 90', 'safari >= 15', 'firefox >= 95']

const cloudApiOrigin = process.env.PORTAL_CLOUD_API_ORIGIN || 'https://auth.13022912.xyz'
const licensePublicKeyJwk =
  process.env.PORTAL_LICENSE_PUBLIC_KEY_JWK ||
  '{"key_ops":["verify"],"ext":true,"kty":"EC","x":"YL1tJ5zuD_VC7zpvgkskJ30k0U3FuwynkfX6MFDdoQw","y":"N5b_hliDNsnH8NMIaCCfUN2oCk7PzjtxZtWDtuo2pOs","crv":"P-256"}'
const tavernWebUrl = process.env.PORTAL_TAVERN_WEB_URL || 'https://tavern.13022912.xyz'

const cssLoader = {
  loader: 'builtin:lightningcss-loader',
  options: { targets },
}

export default defineConfig({
  mode: dev ? 'development' : 'production',
  entry: './src/main.tsx',
  output: {
    path: path.resolve(root, 'dist'),
    publicPath: '/',
    filename: 'static/js/[name].[contenthash:8].js',
    cssFilename: 'static/css/[name].[contenthash:8].css',
    clean: true,
  },
  devtool: dev ? 'cheap-module-source-map' : false,
  resolve: {
    extensions: ['.tsx', '.ts', '.js'],
    extensionAlias: { '.js': ['.ts', '.tsx', '.js'] },
  },
  module: {
    parser: { 'css/module': { namedExports: false } },
    generator: { 'css/module': { localIdentName: '[local]-[hash:6]' } },
    rules: [
      { test: /\.module\.css$/, type: 'css/module', use: [cssLoader] },
      { test: /\.css$/, exclude: /\.module\.css$/, type: 'css', use: [cssLoader] },
      {
        test: /\.(j|t)sx?$/,
        exclude: /[\\/]node_modules[\\/]/,
        loader: 'builtin:swc-loader',
        options: {
          jsc: {
            parser: { syntax: 'typescript', tsx: true },
            transform: { react: { runtime: 'automatic', development: dev } },
            externalHelpers: true,
          },
          env: { targets },
        },
        type: 'javascript/auto',
      },
    ],
  },
  plugins: [
    new rspack.DefinePlugin({
      __PORTAL_CLOUD_API_ORIGIN__: JSON.stringify(cloudApiOrigin),
      __PORTAL_LICENSE_PUBLIC_KEY_JWK__: JSON.stringify(licensePublicKeyJwk),
      __PORTAL_TAVERN_WEB_URL__: JSON.stringify(tavernWebUrl),
    }),
    new rspack.HtmlRspackPlugin({
      template: './src/index.html',
      scriptLoading: 'defer',
    }),
    new rspack.CopyRspackPlugin({
      patterns: [{ from: path.resolve(root, 'public'), to: '.', noErrorOnMissing: true }],
    }),
  ],
  performance: { hints: false },
  devServer: {
    host: '0.0.0.0',
    port: 8092,
    allowedHosts: 'all',
    historyApiFallback: true,
  },
})
