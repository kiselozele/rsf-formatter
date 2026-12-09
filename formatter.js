const fs = require('fs');
const os = require('os');
const path = require('path');

const BUNDLED_RULES_PATH = path.join(__dirname, 'default-rules.json');

// Python's \s for str patterns (str.isspace()), excluding the BOM that JS \s matches.
const PYTHON_WHITESPACE =
    '\\t\\n\\v\\f\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';

/**
 * Loads the rules bundled with the extension, or an explicitly configured
 * rules file. There is no dependency on vscode-tools.
 *
 * @param {string} [configuredPath]
 * @returns {{ rules: Array<{ pattern: string, replacement: string }>, source: string }}
 */
function loadRules(configuredPath) {
    if (configuredPath && configuredPath.trim()) {
        return readRules(configuredPath.trim());
    }

    return readRules(BUNDLED_RULES_PATH);
}

/**
 * @param {string} filePath
 * @returns {{ rules: Array<{ pattern: string, replacement: string }>, source: string }}
 */
function readRules(filePath) {
    let raw;
    try {
        raw = fs.readFileSync(filePath, 'utf8');
    } catch (error) {
        throw new Error(`Could not read rules file "${filePath}": ${error.message}`);
    }

    let parsed;
    try {
        parsed = JSON.parse(raw);
    } catch (error) {
        throw new Error(`Invalid JSON in rules file "${filePath}": ${error.message}`);
    }

    if (!parsed || !Array.isArray(parsed.rules)) {
        throw new Error(`Rules file "${filePath}" must contain a "rules" array.`);
    }

    for (const rule of parsed.rules) {
        if (
            !rule ||
            typeof rule.pattern !== 'string' ||
            typeof rule.replacement !== 'string'
        ) {
            throw new Error(
                `Every rule in "${filePath}" must have string "pattern" and "replacement" properties.`
            );
        }
    }

    return { rules: parsed.rules, source: filePath };
}

/**
 * Translates the Python-specific parts of a pattern that differ from JS RegExp.
 * Currently this makes \s and \S match Python's Unicode whitespace exactly.
 *
 * @param {string} pattern
 * @returns {string}
 */
function toJavaScriptPattern(pattern) {
    let result = '';
    let inCharacterClass = false;

    for (let i = 0; i < pattern.length; i++) {
        const char = pattern[i];

        if (char === '\\') {
            const next = pattern[i + 1];

            if (next === 's') {
                result += inCharacterClass
                    ? PYTHON_WHITESPACE
                    : `[${PYTHON_WHITESPACE}]`;
                i++;
                continue;
            }

            if (next === 'S') {
                result += inCharacterClass
                    ? '\\S'
                    : `[^${PYTHON_WHITESPACE}]`;
                i++;
                continue;
            }

            result += char;
            if (next !== undefined) {
                result += next;
                i++;
            }
            continue;
        }

        if (char === '[') {
            inCharacterClass = true;
        } else if (char === ']') {
            inCharacterClass = false;
        }

        result += char;
    }

    return result;
}

/**
 * Expands a Python re.sub replacement template. Python uses \1 / \g<name>
 * for groups and treats "$" literally, so "$1$2" stays "$1$2".
 *
 * @param {string} template
 * @param {string[]} captures
 * @param {Record<string, string> | undefined} namedGroups
 * @returns {string}
 */
function expandReplacement(template, captures, namedGroups) {
    let result = '';

    for (let i = 0; i < template.length; i++) {
        const char = template[i];

        if (char !== '\\') {
            result += char;
            continue;
        }

        const next = template[i + 1];
        if (next === undefined) {
            throw new Error('Replacement template ends with a backslash.');
        }

        if (next >= '1' && next <= '9') {
            let digits = next;
            if (template[i + 2] >= '0' && template[i + 2] <= '9') {
                digits += template[i + 2];
                i++;
            }
            result += captures[Number(digits)] ?? '';
            i++;
            continue;
        }

        if (next === 'g') {
            const closingBracket = template.indexOf('>', i + 2);
            if (closingBracket === -1) {
                throw new Error('Replacement template has an unterminated \\g<...> group.');
            }

            const group = template.slice(i + 3, closingBracket);
            if (/^\d+$/.test(group)) {
                result += captures[Number(group)] ?? '';
            } else {
                result += namedGroups?.[group] ?? '';
            }

            i = closingBracket;
            continue;
        }

        const escapes = {
            a: '\x07',
            b: '\b',
            f: '\f',
            n: '\n',
            r: '\r',
            t: '\t',
            v: '\v',
            '\\': '\\'
        };

        if (Object.prototype.hasOwnProperty.call(escapes, next)) {
            result += escapes[next];
            i++;
            continue;
        }

        // Python 3.7+ rejects unknown ASCII-letter escapes. Keep other escapes
        // (for example \&) as-is, which matches Python's behaviour.
        if (/[A-Za-z]/.test(next)) {
            throw new Error(`Invalid escape "\\${next}" in replacement template.`);
        }
        result += `\\${next}`;
        i++;
    }

    return result;
}

/**
 * Applies all rules the same way the Python script does: one global re.sub
 * per rule, in order, with re.MULTILINE.
 *
 * @param {string} text
 * @param {Array<{ pattern: string, replacement: string }>} rules
 * @returns {string}
 */
function applyRules(text, rules) {
    let result = text;

    for (const rule of rules) {
        const regex = new RegExp(toJavaScriptPattern(rule.pattern), 'gm');

        result = result.replace(regex, (...args) => {
            const last = args[args.length - 1];
            const namedGroups =
                typeof last === 'object' && last !== null ? last : undefined;
            const captures = args.slice(0, namedGroups ? -3 : -2);
            return expandReplacement(rule.replacement, captures, namedGroups);
        });
    }

    return result;
}

/**
 * Reads the file with universal newlines and writes it back using os.EOL,
 * matching pathlib.Path.read_text()/write_text() on Windows.
 *
 * @param {string} filePath
 * @param {string} [configuredRulesPath]
 * @returns {{ ruleCount: number, rulesSource: string }}
 */
function cleanFile(filePath, configuredRulesPath) {
    const { rules, source } = loadRules(configuredRulesPath);

    const original = fs.readFileSync(filePath, 'utf8');
    const normalized = original.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const cleaned = applyRules(normalized, rules);
    const output = os.EOL === '\n' ? cleaned : cleaned.replace(/\n/g, os.EOL);

    fs.writeFileSync(filePath, output, 'utf8');

    return { ruleCount: rules.length, rulesSource: source };
}

module.exports = {
    applyRules,
    cleanFile,
    loadRules,
    toJavaScriptPattern
};
