export * from './plugin-api'
import type {Plugin} from './plugin-api'
export function defineTerminal(spec:{id:string,name:string,command:string,args?:string[],version?:string,platforms?:string[]}):Plugin
export function serialize(manifest:Plugin):string
export function digest(data:string|Uint8Array):string
