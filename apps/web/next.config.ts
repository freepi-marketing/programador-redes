import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  transpilePackages: ['@programador/db', '@programador/publishers'],
}

export default nextConfig
