export interface Plugin {
  id: string
  name: string
  version: string
  protocol?: 1
  description?: string
  platforms?: string[]
  projectScope?: 'directory'
  entries?: {gui?: string; service?: string; cli?: TerminalEntry; tui?: TerminalEntry}
  engines: {harnessDesk: string}
  ui?: string
  backend?: string
  icon?: string
  methods?: string[]
  permissions: string[]
  contributes?: {background?: boolean; linkedCleanup?: 1; commands?: string[]; shortcuts?: Record<string,string>; events?: string[]; links?: string[]; provides?: string; label?: string; split?: number; schedule?: boolean; serial?: boolean | string[]; migrateMode?: boolean}
}
export interface CatalogItem extends Pick<Plugin,'id'|'name'|'version'|'description'> {
  builtin?: boolean
  sha256: string
}
export type TerminalEntry = {runtime:'node';file:string;args?:string[]} | {runtime:'external';command:string;args?:string[]}
export interface Desk {
  /** Restricted to the two first-party desktop participants. */
  linked?(action:'review', payload:{agent:string;id:string}|{folder:string;id:string}):Promise<void>
  linked?(action:'counts', payload:{folder:string}):Promise<Record<string,{total:number;active:boolean}>>
  route?(kind:'session'|'git'|'resume', payload:{project?:string;id?:string;agent?:string}):Promise<void>
  invoke(method: string, ...args: unknown[]): Promise<unknown>
  on(event: string, fn: (value: unknown) => void): () => void
}
export type Native = (action: 'confirm'|'directory'|'copy'|'trash'|'external', value: unknown) => Promise<unknown>
/** Declare contributes.events: ['assistant']. The host resolves the source and return target. */
export interface AssistantEvent {
  taskId: string
  status: 'working'|'waiting'|'review'|'failed'|'done'|'success'|'cancelled'
  title?: string
  progress?: number
}
export interface Backend {
  start(context: {
    dir: string
    cache: string
    legacy: string
    handle(method: string, fn: (native: Native, ...args: unknown[]) => unknown): void
    emit(event: 'assistant', value: AssistantEvent): void
    emit(event: string, value: unknown): void
  }): Promise<void | (() => boolean)>
}
declare global {interface Window {desk: Desk}}
