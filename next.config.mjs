import { fileURLToPath } from 'node:url'

/** @type {import('next').NextConfig} */
const nextConfig = {
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
  // Lets a phone load `npm run dev` through an ngrok tunnel
  allowedDevOrigins: ['*.ngrok-free.app', '*.ngrok-free.dev', '*.ngrok.app'],
  // Without this every visit asks again for each texture and outfit of Poza Street
  headers: async () => [
    {
      source: '/street/:path*',
      headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=2592000' }],
    },
  ],
  webpack: (config, { isServer }) => {
    config.module.rules.push(
      // Poza Street's large files, named after their contents so browsers can keep them for good
      {
        test: /\.(wasm|bin|glb)$/,
        type: 'asset/resource',
        generator: { filename: 'static/media/[name].[hash:8][ext]', publicPath: '/_next/', emit: !isServer },
      },
      {
        test: /rapier3d-compat[\\/]dist[\\/]rapier\.mjs$/,
        use: fileURLToPath(new URL('./scripts/rapier-loader.cjs', import.meta.url)),
      }
    )
    return config
  },
}

export default nextConfig
