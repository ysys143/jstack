import { isMain } from '../../../runtime/entry.js';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitRoot, run } from './hook-common.js';
import { workspaceDirectory } from './hook-event.js';
import { render } from './hook-output.js';
export function loadRecentChanges(workspace?: string): { hookSpecificOutput: { hookEventName: 'SessionStart'; additionalContext: string } } | undefined {
    const root = workspace ? gitRoot(workspace) || workspace : gitRoot() || process.env.CLAUDE_PROJECT_DIR;
    if (!root || !existsSync(root))
        return;
    let context = '';
    const changelog = join(root, 'docs', 'CHANGELOG.md');
    if (existsSync(changelog)) {
        try {
            const recent = readFileSync(changelog, 'utf8').replace(/\n$/, '').split('\n').slice(-20).join('\n');
            if (recent)
                context = `Recent CHANGELOG entries:\n${recent}\n\n`;
        }
        catch { }
    }
    const result = run('git', ['log', '--oneline', '-10'], root);
    const commits = result.status === 0 ? result.stdout.trimEnd() : '';
    if (commits)
        context += `Recent commits:\n${commits}`;
    return context ? { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: context + '\n' } } : undefined;
}
if (isMain(import.meta.url)) {
    if (process.argv.includes('--host') && process.argv.includes('agy')) {
        let context: string | undefined;
        try {
            const cwd = workspaceDirectory(JSON.parse(readFileSync(0, 'utf8')));
            if (cwd) context = loadRecentChanges(cwd)?.hookSpecificOutput.additionalContext;
        } catch { /* The host provided no usable workspace context. */ }
        process.stdout.write(render('agy', 'SessionStart', context ? [{ action: 'context', policy: 'recent-changes', text: context }] : []).stdout);
    } else {
        const result = loadRecentChanges(process.argv.includes('--host') && process.argv.includes('devin') ? process.env.DEVIN_PROJECT_DIR : undefined);
        if (result) console.log(JSON.stringify(result));
    }
}
