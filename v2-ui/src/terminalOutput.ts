import type { PtyEvent } from './host'

type Write = (bytes: Uint8Array | string, complete: () => void) => void
const MAX_PENDING = 4 * 1024 * 1024
const MAX_CHUNKS = 2048

// One queue spans the open-response race, the lazy xterm import and xterm's
// asynchronous parser. Account for a frame until write's callback fires.
export class TerminalOutput {
  private backlog: (Uint8Array | string)[] = []
  private write?: Write
  private bytes = 0
  private chunks = 0
  private skipping = false
  done = false

  receive({ bytes, exit }: PtyEvent) {
    if (this.done) return
    if (bytes?.length) {
      if (this.bytes + bytes.length > MAX_PENDING || this.chunks >= MAX_CHUNKS) {
        if (!this.skipping) {
          this.skipping = true
          this.push('\x18\r\n\x1b[0m[终端输出过快，已跳过部分内容]\r\n')
        }
      } else {
        this.skipping = false
        this.push(new Uint8Array(bytes))
      }
    }
    if (exit) {
      this.done = true
      this.push('\r\n\x1b[90m[进程已退出]\x1b[0m\r\n')
    }
  }

  attach(write: Write) {
    this.write = write
    for (const frame of this.backlog) this.flush(frame)
    this.backlog = []
    return () => { this.write = undefined }
  }

  private push(frame: Uint8Array | string) {
    this.bytes += frame.length
    this.chunks++
    if (this.write) this.flush(frame)
    else this.backlog.push(frame)
  }

  private flush(frame: Uint8Array | string) {
    const length = frame.length
    this.write!(frame, () => {
      this.bytes -= length
      this.chunks--
    })
  }
}
