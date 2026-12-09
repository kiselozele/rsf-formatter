const vscode = require('vscode');
const { cleanFile } = require('./formatter');

const COMMAND_ID = 'rsfFormatter.cleanWhitespace';
const CONFIG_SECTION = 'rsfFormatter';

/** @type {vscode.OutputChannel | undefined} */
let outputChannel;

/**
 * @param {vscode.ExtensionContext} context
 */
function activate(context) {
    outputChannel = vscode.window.createOutputChannel('RSF Formatter');
    context.subscriptions.push(outputChannel);

    context.subscriptions.push(
        vscode.commands.registerCommand(COMMAND_ID, () => cleanWhitespace())
    );
}

function deactivate() {
    // Nothing to dispose: everything is registered in the extension context.
}

async function cleanWhitespace() {
    const editor = vscode.window.activeTextEditor;

    if (!editor) {
        vscode.window.showErrorMessage('RSF Formatter: open a file before running Clean Whitespace.');
        return;
    }

    const document = editor.document;

    if (document.uri.scheme !== 'file') {
        vscode.window.showErrorMessage(
            'RSF Formatter: only files stored on the local disk are supported.'
        );
        return;
    }

    const config = vscode.workspace.getConfiguration(CONFIG_SECTION);
    const saveBeforeRun = config.get('saveBeforeRun', true);
    const rulesPath = (config.get('rulesPath', '') || '').trim();

    if (saveBeforeRun && document.isDirty) {
        const saved = await document.save();
        if (!saved) {
            vscode.window.showErrorMessage(
                'RSF Formatter: the file could not be saved, so it was not cleaned.'
            );
            return;
        }
    }

    const filePath = document.uri.fsPath;

    outputChannel.appendLine('');
    outputChannel.appendLine(`[${new Date().toLocaleTimeString()}] Cleaning ${filePath}`);

    try {
        const { ruleCount, rulesSource } = cleanFile(filePath, rulesPath);
        outputChannel.appendLine(`Applied ${ruleCount} regex rules to ${filePath}`);
        outputChannel.appendLine(`Rules: ${rulesSource}`);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        outputChannel.appendLine(`Error: ${message}`);
        outputChannel.show(true);

        const choice = await vscode.window.showErrorMessage(
            `RSF Formatter: ${message}`,
            'Open Settings'
        );
        if (choice === 'Open Settings') {
            vscode.commands.executeCommand(
                'workbench.action.openSettings',
                `${CONFIG_SECTION}.rulesPath`
            );
        }
        return;
    }

    await reloadFromDisk(document);

    vscode.window.setStatusBarMessage('$(check) RSF Formatter: whitespace cleaned', 4000);
}

/**
 * The formatter rewrites the file on disk. If the document is still clean and
 * visible, ask VS Code to reload it so the formatted content shows up immediately.
 *
 * @param {vscode.TextDocument} document
 */
async function reloadFromDisk(document) {
    try {
        if (document.isDirty || document.isClosed) {
            return;
        }

        const editor = vscode.window.visibleTextEditors.find(
            (candidate) => candidate.document === document
        );

        if (!editor || vscode.window.activeTextEditor !== editor) {
            return;
        }

        await vscode.commands.executeCommand('workbench.action.files.revert');
    } catch (error) {
        outputChannel?.appendLine(
            `Could not reload the file from disk: ${error instanceof Error ? error.message : String(error)}`
        );
    }
}

module.exports = {
    activate,
    deactivate
};
