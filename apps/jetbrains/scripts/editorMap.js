// Maps JetBrains editor, console, terminal, diff, inlay-hint and fold settings to VS Code colors.
const SHARED_DEFAULTS = {
  'editorInlayHint.foreground': '#969696',
  'editor.foldPlaceholderForeground': '#808080',
  'diffEditor.insertedLineBackground': '#9BB95533',
  'diffEditor.removedLineBackground': '#FF000033',
};

const VSCODE_DEFAULTS = {
  dark: {
    ...SHARED_DEFAULTS,
    'editorCursor.foreground': '#AEAFAD',
    'editor.selectionBackground': '#264F78',
    'editorError.foreground': '#F14C4C',
    'editorWarning.foreground': '#CCA700',
    'editorLineNumber.activeForeground': '#C6C6C6',
    'editorGutter.addedBackground': '#487E02',
    'editorGutter.modifiedBackground': '#1B81A8',
    'badge.background': '#4D4D4D',
  },
  light: {
    ...SHARED_DEFAULTS,
    'editor.selectionBackground': '#ADD6FF',
    'editorError.foreground': '#E51400',
    'editorWarning.foreground': '#BF8803',
    'editorLineNumber.activeForeground': '#0B216F',
    'editorGutter.addedBackground': '#48985D',
    'editorGutter.modifiedBackground': '#2090D3',
    'badge.background': '#C4C4C4',
  },
};

const EDITOR_COLORS = [
  ['editor.lineHighlightBackground', 'CARET_ROW_COLOR', 'bg'],
  ['editor.selectionBackground', 'SELECTION_BACKGROUND', 'selection'],
  ['editorCursor.foreground', 'CARET_COLOR', 'fg'],
  ['editorLineNumber.foreground', 'LINE_NUMBERS_COLOR', 'fgSubtle'],
  ['editorLineNumber.activeForeground', 'LINE_NUMBER_ON_CARET_ROW_COLOR', 'fg'],
  ['editorGutter.background', 'GUTTER_BACKGROUND', 'bg'],
  ['editorIndentGuide.background1', 'INDENT_GUIDE', 'border'],
  ['editorIndentGuide.activeBackground1', 'SELECTED_INDENT_GUIDE', 'fgSubtle'],
  ['editorWhitespace.foreground', 'WHITESPACES', 'fgSubtle'],
  ['editorHoverWidget.background', 'DOCUMENTATION_COLOR', 'bgWidget'],
];

const WAVE = { EFFECT_TYPE: '2' };
const EDITOR_ATTRIBUTES = [
  ['editor.findMatchBackground', 'SEARCH_RESULT_ATTRIBUTES', 'BACKGROUND', 'findMatch'],
  ['editor.findMatchBackground', 'WRITE_SEARCH_RESULT_ATTRIBUTES', 'BACKGROUND', 'findMatch'],
  [
    'editor.findMatchHighlightBackground',
    'TEXT_SEARCH_RESULT_ATTRIBUTES',
    'BACKGROUND',
    'findMatch',
  ],
  [
    'editor.wordHighlightBackground',
    'IDENTIFIER_UNDER_CARET_ATTRIBUTES',
    'BACKGROUND',
    'selection',
  ],
  [
    'editor.wordHighlightStrongBackground',
    'WRITE_IDENTIFIER_UNDER_CARET_ATTRIBUTES',
    'BACKGROUND',
    'selection',
  ],
  ['editorBracketMatch.background', 'MATCHED_BRACE_ATTRIBUTES', 'BACKGROUND', 'selection'],
  ['editorError.foreground', 'ERRORS_ATTRIBUTES', 'EFFECT_COLOR', 'error', WAVE],
  ['editorWarning.foreground', 'WARNING_ATTRIBUTES', 'EFFECT_COLOR', 'warning', WAVE],
  ['editorError.foreground', 'WRONG_REFERENCES_ATTRIBUTES', 'FOREGROUND', 'error'],
];

const BASE_STEMS = 'BLACK RED GREEN YELLOW BLUE MAGENTA CYAN'.split(' ');
const CONSOLE_STEMS = [
  ...BASE_STEMS,
  'GRAY',
  'DARKGRAY',
  ...BASE_STEMS.slice(1).map((s) => `${s}_BRIGHT`),
  'WHITE',
];
const BLOCK_STEMS = [
  ...BASE_STEMS,
  'WHITE',
  ...BASE_STEMS.map((s) => `${s}_BRIGHT`),
  'WHITE_BRIGHT',
];
const ANSI_NAMES = 'black red green yellow blue magenta cyan white'.split(' ');
const ansiName = (i) => (i < 8 ? '' : 'bright ') + ANSI_NAMES[i % 8];

function extraSettings({ lookup, paint, alpha, palette, background, gutterBackground }) {
  const colors = {};
  const attributes = {};
  const hash = (hex) => '#' + hex;
  const first = (...names) => names.map(lookup).find((c) => c !== undefined);

  const termBg = paint(lookup('terminal.background') ?? palette.ui.bg, palette.ui.bg);
  colors.CONSOLE_BACKGROUND_KEY = termBg;
  attributes.CONSOLE_NORMAL_OUTPUT = {
    FOREGROUND: paint(lookup('terminal.foreground') ?? palette.ui.fg, hash(termBg)),
  };
  attributes.CONSOLE_ERROR_OUTPUT = { FOREGROUND: palette.ansi[1].slice(1).toUpperCase() };
  palette.ansi.forEach((ansi, i) => {
    const color = ansi.slice(1).toUpperCase();
    const pair = { FOREGROUND: color, BACKGROUND: color };
    attributes[`CONSOLE_${CONSOLE_STEMS[i]}_OUTPUT`] = pair;
    attributes[`BLOCK_TERMINAL_${BLOCK_STEMS[i]}`] = pair;
  });

  const inserted = lookup('diffEditor.insertedLineBackground');
  attributes.DIFF_INSERTED = {
    BACKGROUND: paint(inserted, background),
    ERROR_STRIPE_COLOR: paint(
      first('editorOverviewRuler.addedForeground', 'editorGutter.addedBackground'),
      background
    ),
  };
  attributes.DIFF_DELETED = {
    BACKGROUND: paint(lookup('diffEditor.removedLineBackground'), background),
    ERROR_STRIPE_COLOR: paint(
      first(
        'editorOverviewRuler.deletedForeground',
        'editorGutter.deletedBackground',
        'editorError.foreground'
      ),
      background
    ),
  };
  attributes.DIFF_MODIFIED = {
    BACKGROUND: paint(lookup('editorGutter.modifiedBackground'), background, alpha(inserted)),
    ERROR_STRIPE_COLOR: paint(
      first('editorOverviewRuler.modifiedForeground', 'editorGutter.modifiedBackground'),
      background
    ),
  };

  colors.ADDED_LINES_COLOR = paint(lookup('editorGutter.addedBackground'), gutterBackground);
  colors.MODIFIED_LINES_COLOR = paint(lookup('editorGutter.modifiedBackground'), gutterBackground);
  colors.DELETED_LINES_COLOR = paint(
    first('editorGutter.deletedBackground', 'editorError.foreground'),
    gutterBackground
  );

  const hint = (kind) => {
    const set = first(`editorInlayHint.${kind}Background`, 'editorInlayHint.background');
    const chip = set ? paint(set, background) : paint(lookup('badge.background'), background, 0.1);
    return {
      FOREGROUND: paint(
        first(`editorInlayHint.${kind}Foreground`, 'editorInlayHint.foreground'),
        hash(chip)
      ),
      BACKGROUND: chip,
    };
  };
  const typeHint = hint('type');
  attributes.INLAY_DEFAULT = typeHint;
  attributes.INLINE_PARAMETER_HINT = hint('parameter');
  attributes.INLAY_TEXT_WITHOUT_BACKGROUND = { FOREGROUND: typeHint.FOREGROUND };

  const fold = lookup('editor.foldBackground');
  const foldChip = fold
    ? paint(fold, background)
    : paint(lookup('editor.selectionBackground'), background, 0.3);
  attributes.FOLDED_TEXT_ATTRIBUTES = {
    FOREGROUND: paint(lookup('editor.foldPlaceholderForeground'), hash(foldChip)),
    BACKGROUND: foldChip,
  };
  return { colors, attributes };
}

function editorKeyRows() {
  return [
    [
      'Editor',
      ['TEXT'],
      'FOREGROUND, BACKGROUND',
      'the `source` rule (plain code), else `editor.foreground`; `editor.background`',
    ],
    [
      'Editor',
      ['INJECTED_LANGUAGE_FRAGMENT'],
      'BACKGROUND',
      '`editor.background` (VS Code tints nothing)',
    ],
    ...EDITOR_COLORS.map(([name, key]) => ['Editor', [key], 'color', `\`${name}\``]),
    ...EDITOR_ATTRIBUTES.map(([name, key, channel]) => ['Editor', [key], channel, `\`${name}\``]),
  ];
}

function extraKeyRows() {
  const ansi = (i) => `ANSI ${ansiName(i)} (\`palette.ansi[${i}]\`)`;
  return [
    ['Console and terminal', ['CONSOLE_BACKGROUND_KEY'], 'color', '`terminal.background`'],
    ['Console and terminal', ['CONSOLE_NORMAL_OUTPUT'], 'FOREGROUND', '`terminal.foreground`'],
    ['Console and terminal', ['CONSOLE_ERROR_OUTPUT'], 'FOREGROUND', 'ANSI red'],
    ...CONSOLE_STEMS.map((s, i) => [
      'Console and terminal',
      [`CONSOLE_${s}_OUTPUT`],
      'FOREGROUND, BACKGROUND',
      ansi(i),
    ]),
    ...BLOCK_STEMS.map((s, i) => [
      'Console and terminal',
      [`BLOCK_TERMINAL_${s}`],
      'FOREGROUND, BACKGROUND',
      ansi(i),
    ]),
    ['Diff', ['DIFF_INSERTED'], 'BACKGROUND', '`diffEditor.insertedLineBackground`'],
    ['Diff', ['DIFF_DELETED'], 'BACKGROUND', '`diffEditor.removedLineBackground`'],
    [
      'Diff',
      ['DIFF_MODIFIED'],
      'BACKGROUND',
      '`editorGutter.modifiedBackground` at the strength of the inserted-line background (VS Code has no modified color)',
    ],
    [
      'Diff',
      ['DIFF_INSERTED', 'DIFF_DELETED', 'DIFF_MODIFIED'],
      'ERROR_STRIPE_COLOR',
      '`editorOverviewRuler.*Foreground`, else `editorGutter.*Background`',
    ],
    ['Diff', ['ADDED_LINES_COLOR'], 'color', '`editorGutter.addedBackground`'],
    ['Diff', ['MODIFIED_LINES_COLOR'], 'color', '`editorGutter.modifiedBackground`'],
    [
      'Diff',
      ['DELETED_LINES_COLOR'],
      'color',
      '`editorGutter.deletedBackground`, else `editorError.foreground`',
    ],
    [
      'Inlay hints',
      ['INLAY_DEFAULT'],
      'FOREGROUND, BACKGROUND',
      '`editorInlayHint.typeForeground` / `typeBackground`, else the base pair',
    ],
    [
      'Inlay hints',
      ['INLINE_PARAMETER_HINT'],
      'FOREGROUND, BACKGROUND',
      '`editorInlayHint.parameterForeground` / `parameterBackground`, else the base pair',
    ],
    [
      'Inlay hints',
      ['INLAY_TEXT_WITHOUT_BACKGROUND'],
      'FOREGROUND',
      '`editorInlayHint.typeForeground`',
    ],
    [
      'Folding',
      ['FOLDED_TEXT_ATTRIBUTES'],
      'FOREGROUND, BACKGROUND',
      '`editor.foldPlaceholderForeground` / `editor.foldBackground`',
    ],
  ];
}

const editorKeyNames = () => [
  ...new Set([...editorKeyRows(), ...extraKeyRows()].flatMap(([, keys]) => keys)),
];

module.exports = {
  VSCODE_DEFAULTS,
  EDITOR_COLORS,
  EDITOR_ATTRIBUTES,
  extraSettings,
  editorKeyRows,
  extraKeyRows,
  editorKeyNames,
};
