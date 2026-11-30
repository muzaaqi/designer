import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { devtools } from '@tanstack/devtools-vite'

import { tanstackStart } from '@tanstack/react-start/plugin/vite'

import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { nitro } from 'nitro/vite'
import neon from './neon-vite-plugin.ts'

function suppressUseClientWarning<
  TWarning extends { code?: string; message?: string },
>(warning: TWarning, defaultHandler: (warning: TWarning) => void) {
  if (
    warning.code === 'MODULE_LEVEL_DIRECTIVE' &&
    warning.message?.includes('use client')
  ) {
    return
  }
  defaultHandler(warning)
}

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  build: {
    rolldownOptions: {
      onwarn: suppressUseClientWarning,
    },
  },
  plugins: [
    devtools(),
    nitro({
      features: { websocket: true },
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
      routes: {
        '/api/ws/orders': './src/server/ws/order-chat.ts',
      },
      rollupConfig: {
        external: [/^@sentry\//],
        onwarn: suppressUseClientWarning,
      },
    }),
    neon,
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ],
})

export default config
