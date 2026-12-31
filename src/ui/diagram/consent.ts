import { readStored, writeStored } from '../../lib/safeStorage'

// PlantUML sends the diagram source to a public server, so it is off until the user says yes.
const KEY = 'mdreadar:plantuml'
const listeners = new Set<() => void>()

export const plantUmlAllowed = (): boolean => readStored(KEY) === '1'

export function setPlantUmlAllowed(allowed: boolean): void {
  writeStored(KEY, allowed ? '1' : null)
  listeners.forEach((listener) => listener())
}

export function onPlantUmlConsent(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
