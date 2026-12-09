# RSF Formatter

A small, self-contained VS Code extension that cleans whitespace in the active
file from the Command Palette.

It is a JavaScript port of this VS Code task, with no Python and no external
script dependency:

```json
{
    "label": "Clean whitespace",
    "type": "process",
    "command": "python",
    "args": [
        "${env:USERPROFILE}/vscode-tools/apply_regex.py",
        "${file}"
    ],
    "problemMatcher": []
}
```

The regex rules are bundled with the extension in `default-rules.json`, so
`vscode-tools` and Python are no longer needed.

## Usage

1. Open a file on the local disk.
2. Press `Ctrl+Shift+P`.
3. Run **RSF Formatter: Clean Whitespace**.

The command is also available in the editor's right-click context menu.

The file is saved first by default, the bundled rules are applied in order, and
the file is reloaded so the result is visible immediately. Output and errors are
written to the **RSF Formatter** output panel.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `rsfFormatter.rulesPath` | *(empty)* | Optional path to a custom rules JSON file. Empty uses the bundled rules. |
| `rsfFormatter.saveBeforeRun` | `true` | Save the active file before running the formatter. |

## Rules

The bundled `default-rules.json` is a copy of the rules the Python script used:

```json
{
    "rules": [
        { "pattern": " +", "replacement": "\t" },
        { "pattern": "\t+", "replacement": "\t" },
        { "pattern": "\t$", "replacement": "" },
        { "pattern": "^\\s*\\r?\\n", "replacement": "\n" },
        { "pattern": "(\\r?\\n)[ \\t]*(\\r?\\n)(?:[ \\t]*\\r?\\n)+", "replacement": "$1$2" }
    ]
}
```

Rules are applied with global, multiline matching, exactly like the Python
script's `re.sub(..., flags=re.MULTILINE)`.

Replacement strings follow Python `re.sub` syntax: `\1`, `\g<name>`, `\n`,
`\t`, etc. A `$` is literal, so `$1$2` stays `$1$2`, matching the Python
behaviour. Custom rules can be supplied with `rsfFormatter.rulesPath`.

The extension also reproduces the Python script's file handling:

- Reads UTF-8 and normalizes line endings to `\n` while matching.
- Writes UTF-8 using the platform line ending (`\r\n` on Windows).

## Development

No build step and no runtime dependencies.

1. Open this folder in VS Code.
2. Press `F5` to start an Extension Development Host.
3. In the new window, open a file and run **RSF Formatter: Clean Whitespace**.

## Packaging and installing

```powershell
npm install
npm run package
code --install-extension rsf-formatter-0.0.2.vsix
```

Alternatively, `npx --yes @vscode/vsce package` without installing dev
dependencies.

## Development kits

Required to build/package:

- **Node.js + npm** — for `@vscode/vsce`. Running and debugging the extension
  with `F5` needs neither npm nor any other SDK, because the extension is plain
  JavaScript with no dependencies.

Not required:

- **Python** — no longer used at runtime.
- **`vscode-tools`** — the rules are bundled.
- A separate VS Code SDK, TypeScript, Yeoman/`yo code`, or a C++ toolchain.
