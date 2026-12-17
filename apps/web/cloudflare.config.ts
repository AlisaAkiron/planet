import { bindings, defineConfig } from 'cf/config'

export default defineConfig({
  worker: {
    name: 'planet',
    entrypoint: '@tanstack/react-start/server-entry',
    compatibilityDate: '2026-07-08',
    compatibilityFlags: ['nodejs_compat'],
    previewUrls: false,
    observability: {
      enabled: true,
      headSamplingRate: 1,
    },
    limits: {
      cpuMs: 10000,
    },
    env: {
      PLANET_CACHE: bindings.kv({
        id: '7bdc903de03445888169352aeb41d539',
      }),
      ASSETS: bindings.assets(),
    },
  },
})
