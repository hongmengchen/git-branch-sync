// One window per PTY. Counts UTF-16 units, as does xterm's string writer.
// ACKs are cumulative: a duplicate, stale or forged future ack cannot grant credit.
export function outputFlow(
  terminal: {pause():void;resume():void},
  publish: (frame:{data:string;seq?:number})=>void,
  high = 256 * 1024,
  low = 64 * 1024
) {
  let sent=0, consumed=0, lastReceipt=0, paused=false
  const stride=Math.max(1, Math.floor(low/2))
  return {
    write(data:string) {
      if (!data) return
      sent+=data.length
      if (!paused && sent-consumed>=high) {
        paused=true
        terminal.pause()
      }
      // Avoid an IPC reply for every keystroke. Request a final receipt
      // whenever paused, including any output already queued by ConPTY.
      if(paused || sent-lastReceipt>=stride) {
        lastReceipt=sent
        publish({data,seq:sent})
      } else publish({data})
    },
    ack(seq:number) {
      if (!Number.isSafeInteger(seq) || seq<=consumed || seq>sent) return
      consumed=seq
      if (paused && sent-consumed<=low) {
        paused=false
        terminal.resume()
      }
    }
  }
}
