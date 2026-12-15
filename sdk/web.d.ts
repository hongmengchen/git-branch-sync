export interface WebDesk {
  ready(): void
  invoke(method: 'clipboard.write', text: string): Promise<void>
}
declare global { interface Window {desk: WebDesk} }
