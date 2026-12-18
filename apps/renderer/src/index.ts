import { createRendererServer } from './server.ts'
import { startTelemetry } from './telemetry.ts'

const telemetry = startTelemetry()

const port = Number(process.env.PORT ?? 3001)
const host = process.env.HOST ?? '0.0.0.0'
const secret = process.env.RENDER_SECRET || undefined

const server = createRendererServer({ secret })

server.listen(port, host, () => {
  console.log(`@planet/renderer listening on http://${host}:${port}`)
})

let shuttingDown = false

const shutdown = () => {
  if (shuttingDown) return
  shuttingDown = true

  server.close(async () => {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        telemetry.shutdown(),
        new Promise<void>(resolve => {
          timer = setTimeout(resolve, 5000)
          timer.unref()
        }),
      ])
    } catch (error) {
      console.error('Failed to shut down telemetry cleanly', error)
    } finally {
      if (timer) clearTimeout(timer)
      process.exit(0)
    }
  })
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
