/**
 * Claude Code loads one hooks module per plugin. This is jstack's: it registers every mod jstack
 * ships, each kept in its own folder with its own manifest and tests, so `claude plugin test` still
 * runs each one in place. A mod added to jstack is registered here and in tests/test_mods.ts.
 */
import type { Register } from 'claude-code'
import { register as spinnerCat } from '../../spinner-cat/hooks/spinner-cat.tsx'
import { register as stackViewer } from '../../stack-viewer/hooks/stack-viewer.tsx'

export const register: Register = (on, options) => {
  stackViewer(on, options)
  spinnerCat(on, options)
}
