import { createRendererServer } from './server.ts'

const port = Number(process.env.PORT ?? 3001)
const host = process.env.HOST ?? '0.0.0.0'
const secret = process.env.RENDER_SECRET || undefined

const server = createRendererServer({ secret })

server.listen(port, host, () => {
  console.log(`@planet/renderer listening on http://${host}:${port}`)
})

const shutdown = () => {
  server.close(() => {
    process.exit(0)
  })
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
