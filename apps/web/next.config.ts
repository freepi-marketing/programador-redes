import path from 'node:path'
import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  transpilePackages: ['@programador/comments', '@programador/db', '@programador/publishers', '@programador/storage'],
  // Servidor autónomo para la imagen de Docker; el rastreo de archivos parte de la raíz del monorepo.
  output: 'standalone',
  // Next 15 compila este archivo a CommonJS (el paquete no es "type: module"), así que no hay import.meta.
  outputFileTracingRoot: path.join(__dirname, '../..'),
  // La pantalla de permiso de Claude no se puede incrustar en otro sitio (clickjacking).
  async headers() {
    return [
      {
        source: '/oauth/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
    ]
  },
}

export default nextConfig
