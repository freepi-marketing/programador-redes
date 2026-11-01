export interface Task {
  name: string
  run: () => Promise<void>
}

type Logger = Pick<Console, 'error'>

export async function tick(tasks: Task[], log: Logger = console): Promise<void> {
  for (const task of tasks) {
    try {
      await task.run()
    } catch (err) {
      log.error(`[${task.name}]`, err)
    }
  }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => { clearTimeout(timer); resolve() }, { once: true })
  })
}

/** Corre las tareas cada `intervalMs` (contando desde el inicio de cada ciclo) hasta que se aborte. */
export async function runForever(tasks: Task[], intervalMs: number, signal: AbortSignal): Promise<void> {
  while (!signal.aborted) {
    const started = Date.now()
    await tick(tasks)
    await sleep(Math.max(0, intervalMs - (Date.now() - started)), signal)
  }
}

/** Envuelve una tarea para que corra como máximo una vez cada `intervalMs`, aunque el ciclo sea más frecuente. */
export function every(intervalMs: number, run: () => Promise<void>, now: () => number = Date.now): () => Promise<void> {
  let last = Number.NEGATIVE_INFINITY
  return async () => {
    if (now() - last < intervalMs) return
    last = now()
    await run()
  }
}

/** Quien llame mientras corre recibe la misma corrida: el trabajo y una petición aparte no se enciman. */
export function singleFlight(run: () => Promise<void>): () => Promise<void> {
  let current: Promise<void> | null = null
  return () => {
    current ??= run().finally(() => { current = null })
    return current
  }
}

/** Arranca una tarea larga sin detener el ciclo (publicar no espera) y sin encimar corridas. */
export function inBackground(name: string, run: () => Promise<void>, log: Logger = console): () => Promise<void> {
  let running = false
  return async () => {
    if (running) return
    running = true
    void run()
      .catch((err) => log.error(`[${name}]`, err))
      .finally(() => { running = false })
  }
}
