export interface Plugin {
  id: string
  name: string
  version: string
  description: string
  engines: {harnessDesk: string}
  ui: string
  backend: string
  icon: string
  methods: string[]
  permissions: string[]
  contributes?: {label?: string; split?: number; schedule?: boolean; serial?: boolean | string[]; migrateMode?: boolean}
}
export interface CatalogItem extends Pick<Plugin,'id'|'name'|'version'|'description'> {
  builtin?: boolean
  sha256: string
}
export interface Desk {
  invoke(method: string, ...args: unknown[]): Promise<unknown>
  on(event: string, fn: (value: unknown) => void): () => void
}
export type Native = (action: 'confirm'|'directory'|'copy'|'trash'|'external', value: unknown) => Promise<unknown>
export interface Backend {
  start(context: {
    dir: string
    cache: string
    legacy: string
    handle(method: string, fn: (native: Native, ...args: unknown[]) => unknown): void
    emit(event: string, value: unknown): void
  }): Promise<void | (() => boolean)>
}
declare global {interface Window {desk: Desk}}
