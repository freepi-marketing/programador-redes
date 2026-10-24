import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  transpilePackages: ['@programador/db', '@programador/publishers', '@programador/storage'],
}

export default nextConfig
