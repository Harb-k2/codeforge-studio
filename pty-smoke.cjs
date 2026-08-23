const pty = require('node-pty')
const shell = process.platform === 'win32' ? 'powershell.exe' : '/bin/bash'
const args = process.platform === 'win32' ? ['-NoLogo'] : []
const session = pty.spawn(shell, args, { name: 'xterm-color', cols: 80, rows: 24, cwd: process.cwd(), env: { ...process.env } })
let output = ''
const timer = setTimeout(() => { session.kill(); process.stdout.write(output.includes('CODEFORGE_PTY_OK') ? 'PTY_OK\n' : `PTY_FAILED:${output}\n`); process.exit(output.includes('CODEFORGE_PTY_OK') ? 0 : 1) }, 4000)
session.onData(data => {
  output += data
  if (output.includes('CODEFORGE_PTY_OK')) {
    clearTimeout(timer)
    session.kill()
    process.stdout.write('PTY_OK\n')
    process.exit(0)
  }
})
session.write('printf "CODEFORGE_PTY_OK\\n"\r')
