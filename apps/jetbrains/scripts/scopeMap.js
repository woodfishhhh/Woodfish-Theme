// Maps JetBrains text attributes to TextMate scope stacks; verified against real IDEs by audit-keys.py.
const pfx = (base) => (s) => `${base} ${s}`;
const java = pfx('source.java');
const py = pfx('source.python');
const go = pfx('source.go');
const rust = pfx('source.rust');
const json = pfx('source.json');
const md = pfx('text.html.markdown');
const ts = pfx('source.ts');
const xml = pfx('text.xml');

const method = 'meta.class.java meta.class.body.java meta.method.java';
const local = `${method} meta.method.body.java`;
const FIELD = java(
  'meta.class.java meta.class.body.java meta.definition.variable.java variable.other.definition.java'
);
const KEYWORD = java('meta.class.java meta.class.body.java storage.modifier.java');
const STRING = java('string.quoted.double.java');
const NUMBER = java('constant.numeric.decimal.java');
const LINE_COMMENT = java('comment.line.double-slash.java');
const BLOCK_COMMENT = java('comment.block.java');
const DOC_COMMENT = java('comment.block.javadoc.java');
const DOC_TAG = java('comment.block.javadoc.java keyword.other.documentation.javadoc.java');
const FN_DECL = java(`${method} meta.method.identifier.java entity.name.function.java`);
const FN_CALL = java(`${local} meta.method-call.java entity.name.function.java`);
const CLASS_REF = java(`${local} storage.type.java`);
const PARAM = java(`${method} meta.method.identifier.java variable.parameter.java`);
const LOCAL_VAR = java(local);
const ANNOTATION = java(
  'meta.class.java meta.class.body.java meta.declaration.annotation.java storage.type.annotation.java'
);
const OPERATOR = java(`${local} keyword.operator.arithmetic.java`);
const PUNCT = java('meta.class.java punctuation.terminator.java');
const BRACES = java('meta.class.java punctuation.section.class.begin.bracket.curly.java');
const ESCAPE = java('string.quoted.double.java constant.character.escape.java');
const TYPE_PARAM = java('meta.class.java storage.type.generic.java');
const KT_ANN = 'source.kotlin meta.declaration.annotation.kotlin storage.type.annotation.kotlin';
const KT_CLASS = 'source.kotlin meta.block.kotlin entity.name.type.class.kotlin';
const KT_PLAIN = 'source.kotlin meta.block.kotlin';
const XML_TAG = xml('meta.tag.xml entity.name.tag.localname.xml');
const XML_BRACKET = xml('meta.tag.xml punctuation.definition.tag.xml');
const XML_ATTR = xml('meta.tag.xml entity.other.attribute-name.localname.xml');
const XML_ENT = xml('constant.character.entity.xml');
const TS_FN = ts('meta.var.expr.ts meta.function-call.ts entity.name.function.ts');
const TS_VAR = ts(
  'meta.var.expr.ts meta.var-single-variable.expr.ts meta.definition.variable.ts variable.other.constant.ts'
);
const TS_PROP = ts(
  'meta.field.declaration.ts meta.definition.property.ts variable.object.property.ts'
);
const MD_H3 = md('markup.heading.markdown heading.3.markdown entity.name.section.markdown');
const MD_LINK = md(
  'meta.paragraph.markdown meta.link.inline.markdown string.other.link.title.markdown'
);
const PY_BUILTIN = py('meta.function-call.python support.function.builtin.python');
const PY_FUNC = py('meta.function.python');
const GO_CALL = go('entity.name.function.support.go');
const GO_VAR = go('variable.other.assignment.go');
const GO_CONST = go('variable.other.constant.go');
const RS_FN = rust('meta.function.definition.rust');
const RS_CALL = rust('meta.function.call.rust entity.name.function.rust');
const RS_TYPE = rust('entity.name.type.rust');

const many = (keys, scopes) => keys.split(' ').map((key) => ({ key, scopes }));

module.exports = [
  ...many('DEFAULT_KEYWORD', KEYWORD),
  ...many('DEFAULT_STRING', STRING),
  ...many('DEFAULT_NUMBER', NUMBER),
  ...many('DEFAULT_LINE_COMMENT', LINE_COMMENT),
  ...many('DEFAULT_BLOCK_COMMENT', BLOCK_COMMENT),
  ...many('DEFAULT_DOC_COMMENT', DOC_COMMENT),
  ...many('DEFAULT_DOC_COMMENT_TAG', DOC_TAG),
  ...many('DEFAULT_DOC_COMMENT_TAG_VALUE DEFAULT_DOC_MARKUP', DOC_COMMENT),
  ...many('DEFAULT_FUNCTION_DECLARATION', FN_DECL),
  ...many('DEFAULT_FUNCTION_CALL DEFAULT_INSTANCE_METHOD DEFAULT_STATIC_METHOD', FN_CALL),
  ...many('DEFAULT_CLASS_NAME DEFAULT_CLASS_REFERENCE DEFAULT_INTERFACE_NAME', CLASS_REF),
  ...many('DEFAULT_PARAMETER DEFAULT_REASSIGNED_PARAMETER', PARAM),
  ...many(
    'DEFAULT_LOCAL_VARIABLE DEFAULT_REASSIGNED_LOCAL_VARIABLE DEFAULT_GLOBAL_VARIABLE',
    LOCAL_VAR
  ),
  ...many('DEFAULT_INSTANCE_FIELD DEFAULT_STATIC_FIELD', FIELD),
  ...many(
    'DEFAULT_CONSTANT',
    ts('meta.var-single-variable.expr.ts meta.definition.variable.ts variable.other.constant.ts')
  ),
  ...many('DEFAULT_METADATA', ANNOTATION),
  ...many('DEFAULT_OPERATION_SIGN', OPERATOR),
  ...many('DEFAULT_COMMA DEFAULT_DOT DEFAULT_SEMICOLON', PUNCT),
  ...many('DEFAULT_BRACES DEFAULT_BRACKETS DEFAULT_PARENTHS', BRACES),
  ...many('DEFAULT_VALID_STRING_ESCAPE', ESCAPE),
  ...many('DEFAULT_PREDEFINED_SYMBOL', PY_BUILTIN),
  ...many('DEFAULT_TAG', XML_TAG),
  ...many('DEFAULT_ATTRIBUTE', XML_ATTR),
  ...many('DEFAULT_ENTITY', XML_ENT),
  ...many('XML_TAG_NAME HTML_TAG_NAME', XML_TAG),
  ...many('XML_TAG HTML_TAG', XML_BRACKET),
  ...many('XML_ATTRIBUTE_NAME HTML_ATTRIBUTE_NAME', XML_ATTR),
  ...many('HTML_ATTRIBUTE_VALUE', xml('meta.tag.xml string.quoted.double.xml')),
  ...many('XML_ENTITY_REFERENCE HTML_ENTITY_REFERENCE', XML_ENT),
  ...many('XML_PROLOGUE', xml('meta.tag.preprocessor.xml entity.name.tag.xml')),
  ...many('XML_TAG_DATA', 'text.xml'),
  ...many('ANNOTATION_NAME_ATTRIBUTES', ANNOTATION),
  ...many(
    'ANNOTATION_ATTRIBUTE_NAME_ATTRIBUTES',
    java(
      'meta.class.java meta.class.body.java meta.declaration.annotation.java constant.other.key.java'
    )
  ),
  ...many('STATIC_METHOD_ATTRIBUTES', FN_CALL),
  ...many('TYPE_PARAMETER_NAME_ATTRIBUTES', TYPE_PARAM),
  ...many('IMPLICIT_ANONYMOUS_CLASS_PARAMETER_ATTRIBUTES', PARAM),
  ...many('INSTANCE_FIELD_ATTRIBUTES STATIC_FIELD_ATTRIBUTES STATIC_FINAL_FIELD_ATTRIBUTES', FIELD),
  ...many('JAVA_KEYWORD', KEYWORD),
  ...many('JAVA_STRING', STRING),
  ...many('JAVA_NUMBER', NUMBER),
  ...many('JAVA_LINE_COMMENT', LINE_COMMENT),
  ...many('JAVA_BLOCK_COMMENT', BLOCK_COMMENT),
  ...many('JAVA_DOC_COMMENT', DOC_COMMENT),
  ...many('JAVA_DOC_TAG', DOC_TAG),
  ...many('JAVA_OPERATION_SIGN', OPERATOR),
  ...many('JAVA_VALID_STRING_ESCAPE', ESCAPE),
  ...many(
    'CLASS_NAME_ATTRIBUTES ABSTRACT_CLASS_NAME_ATTRIBUTES INTERFACE_NAME_ATTRIBUTES ENUM_NAME_ATTRIBUTES',
    CLASS_REF
  ),
  ...many('METHOD_DECLARATION_ATTRIBUTES', FN_DECL),
  ...many('METHOD_CALL_ATTRIBUTES', FN_CALL),
  ...many('CONSTRUCTOR_CALL_ATTRIBUTES', CLASS_REF),
  ...many('CONSTRUCTOR_DECLARATION_ATTRIBUTES', FN_DECL),
  ...many('PARAMETER_ATTRIBUTES LAMBDA_PARAMETER_ATTRIBUTES', PARAM),
  ...many('LOCAL_VARIABLE_ATTRIBUTES REASSIGNED_LOCAL_VARIABLE_ATTRIBUTES', LOCAL_VAR),
  ...many('KOTLIN_KEYWORD', 'source.kotlin storage.modifier.kotlin'),
  ...many('KOTLIN_STRING', STRING),
  ...many('KOTLIN_NUMBER', NUMBER),
  ...many('KOTLIN_LINE_COMMENT', LINE_COMMENT),
  ...many('KOTLIN_BLOCK_COMMENT', BLOCK_COMMENT),
  ...many('KOTLIN_DOC_COMMENT', DOC_COMMENT),
  ...many('KOTLIN_FUNCTION_DECLARATION', FN_DECL),
  ...many(
    'KOTLIN_FUNCTION_CALL KOTLIN_PACKAGE_FUNCTION_CALL KOTLIN_EXTENSION_FUNCTION_CALL',
    FN_CALL
  ),
  ...many(
    'KOTLIN_CONSTRUCTOR KOTLIN_CLASS KOTLIN_ABSTRACT_CLASS KOTLIN_DATA_CLASS KOTLIN_TRAIT KOTLIN_OBJECT KOTLIN_ENUM KOTLIN_TYPE_ALIAS',
    KT_CLASS
  ),
  ...many('KOTLIN_TYPE_PARAMETER', TYPE_PARAM),
  ...many('KOTLIN_PARAMETER', 'source.kotlin meta.group.kotlin variable.parameter.function.kotlin'),
  ...many(
    'KOTLIN_LOCAL_VARIABLE KOTLIN_MUTABLE_VARIABLE KOTLIN_INSTANCE_PROPERTY KOTLIN_PACKAGE_PROPERTY KOTLIN_PROPERTY_WITH_BACKING_FIELD',
    KT_PLAIN
  ),
  ...many('KOTLIN_ANNOTATION KOTLIN_BUILTIN_ANNOTATION', KT_ANN),
  ...many('KOTLIN_STRING_ESCAPE', ESCAPE),
  ...many('KOTLIN_OPERATION_SIGN', OPERATOR),
  ...many('PY.KEYWORD', py('keyword.control.flow.python')),
  ...many('PY.STRING PY.STRING.U', py('string.quoted.single.python')),
  ...many(
    'PY.STRING.B',
    py(
      'meta.function-call.python meta.function-call.arguments.python string.quoted.binary.single.python'
    )
  ),
  ...many('PY.NUMBER', py('constant.numeric.dec.python')),
  ...many('PY.LINE_COMMENT', py('comment.line.number-sign.python')),
  ...many('PY.DOC_COMMENT', py('string.quoted.docstring.multi.python')),
  ...many('PY.FUNC_DEFINITION PY.NESTED_FUNC_DEFINITION', PY_FUNC),
  ...many('PY.FUNCTION_CALL', py('meta.function-call.python meta.function-call.generic.python')),
  ...many(
    'PY.METHOD_CALL',
    py('meta.member.access.python meta.function-call.python meta.function-call.generic.python')
  ),
  ...many('PY.CLASS_DEFINITION', py('meta.class.python entity.name.type.class.python')),
  ...many(
    'PY.PARAMETER',
    py(
      'meta.function.python meta.function.parameters.python variable.parameter.function.language.python'
    )
  ),
  ...many(
    'PY.KEYWORD_ARGUMENT',
    py(
      'meta.function-call.python meta.function-call.arguments.python variable.parameter.function-call.python'
    )
  ),
  ...many('PY.SELF_PARAMETER', py('variable.language.special.self.python')),
  ...many(
    'PY.DECORATOR',
    py('meta.function.decorator.python entity.name.function.decorator.python')
  ),
  ...many('PY.LOCAL_VARIABLE', 'source.python'),
  ...many('PY.ANNOTATION', py('meta.function.python support.type.python')),
  ...many('PY.BUILTIN_NAME', PY_BUILTIN),
  ...many('PY.PREDEFINED_DEFINITION', PY_FUNC),
  ...many('PY.PREDEFINED_USAGE', PY_BUILTIN),
  ...many('PY.OPERATION_SIGN', py('keyword.operator.assignment.python')),
  ...many(
    'PY.VALID_STRING_ESCAPE',
    py('string.quoted.single.python constant.character.escape.python')
  ),
  ...many(
    'JSON.PROPERTY_KEY',
    json('meta.structure.dictionary.json string.json support.type.property-name.json')
  ),
  ...many('JSON.STRING', json('meta.structure.dictionary.value.json string.quoted.double.json')),
  ...many('JSON.NUMBER', json('meta.structure.dictionary.value.json constant.numeric.json')),
  ...many('JSON.KEYWORD', json('meta.structure.dictionary.value.json constant.language.json')),
  ...many(
    'JSON.VALID_ESCAPE',
    json(
      'meta.structure.dictionary.value.json string.quoted.double.json constant.character.escape.json'
    )
  ),
  ...many('JSON.BRACES', json('punctuation.definition.dictionary.begin.json')),
  ...many('JSON.BRACKETS', json('punctuation.definition.array.begin.json')),
  ...many('JSON.COMMA', json('punctuation.separator.dictionary.pair.json')),
  ...many('JSON.COLON', json('punctuation.separator.dictionary.key-value.json')),
  ...many('MARKDOWN_TEXT', md('meta.paragraph.markdown')),
  ...many('MARKDOWN_HEADER', md('markup.heading.markdown entity.name.section.markdown')),
  ...many(
    'MARKDOWN_HEADER_LEVEL_1',
    md('markup.heading.markdown heading.1.markdown entity.name.section.markdown')
  ),
  ...many(
    'MARKDOWN_HEADER_LEVEL_2',
    md('markup.heading.markdown heading.2.markdown entity.name.section.markdown')
  ),
  ...many(
    'MARKDOWN_HEADER_LEVEL_3 MARKDOWN_HEADER_LEVEL_4 MARKDOWN_HEADER_LEVEL_5 MARKDOWN_HEADER_LEVEL_6',
    MD_H3
  ),
  ...many('MARKDOWN_BOLD', md('meta.paragraph.markdown markup.bold.markdown')),
  ...many('MARKDOWN_ITALIC', md('meta.paragraph.markdown markup.italic.markdown')),
  ...many('MARKDOWN_CODE_SPAN', md('meta.paragraph.markdown markup.inline.raw.string.markdown')),
  ...many('MARKDOWN_CODE_BLOCK MARKDOWN_CODE_FENCE', md('markup.fenced_code.block.markdown')),
  ...many(
    'MARKDOWN_CODE_FENCE_MARKER',
    md('markup.fenced_code.block.markdown punctuation.definition.markdown')
  ),
  ...many(
    'MARKDOWN_CODE_FENCE_LANGUAGE',
    md('markup.fenced_code.block.markdown fenced_code.block.language.markdown')
  ),
  ...many('MARKDOWN_LINK_TEXT', MD_LINK),
  ...many(
    'MARKDOWN_LINK_DESTINATION',
    md('meta.paragraph.markdown meta.link.inline.markdown markup.underline.link.markdown')
  ),
  ...many('MARKDOWN_AUTO_LINK', md('meta.paragraph.markdown markup.underline.link.markdown')),
  ...many('MARKDOWN_EXPLICIT_LINK', MD_LINK),
  ...many(
    'MARKDOWN_REFERENCE_LINK',
    md('meta.paragraph.markdown meta.link.reference.markdown string.other.link.title.markdown')
  ),
  ...many(
    'MARKDOWN_LINK_LABEL',
    md(
      'meta.paragraph.markdown meta.link.reference.markdown constant.other.reference.link.markdown'
    )
  ),
  ...many(
    'MARKDOWN_LIST_MARKER',
    md('markup.list.unnumbered.markdown punctuation.definition.list.begin.markdown')
  ),
  ...many('MARKDOWN_BLOCK_QUOTE', md('markup.quote.markdown')),
  ...many(
    'MARKDOWN_BLOCK_QUOTE_MARKER',
    md('markup.quote.markdown punctuation.definition.quote.begin.markdown')
  ),
  ...many(
    'MARKDOWN_HEADER_MARKER',
    md('markup.heading.markdown punctuation.definition.heading.markdown')
  ),
  ...many(
    'MARKDOWN_BOLD_MARKER',
    md('meta.paragraph.markdown markup.bold.markdown punctuation.definition.bold.markdown')
  ),
  ...many(
    'MARKDOWN_ITALIC_MARKER',
    md('meta.paragraph.markdown markup.italic.markdown punctuation.definition.italic.markdown')
  ),
  ...many(
    'MARKDOWN_CODE_SPAN_MARKER',
    md(
      'meta.paragraph.markdown markup.inline.raw.string.markdown punctuation.definition.raw.markdown'
    )
  ),
  ...many('TS.KEYWORD', ts('keyword.control.import.ts')),
  ...many('TS.STRING', ts('string.quoted.single.ts')),
  ...many('TS.NUMBER', ts('constant.numeric.decimal.ts')),
  ...many('TS.LINE_COMMENT', ts('comment.line.double-slash.ts')),
  ...many('TS.BLOCK_COMMENT', ts('comment.block.ts')),
  ...many('TS.DOC_COMMENT', ts('comment.block.documentation.ts')),
  ...many('TS.CLASS TS.EXPORTED_CLASS', ts('entity.name.type.class.ts')),
  ...many('TS.INTERFACE', ts('meta.interface.ts entity.name.type.interface.ts')),
  ...many('TS.TYPE_PARAMETER', ts('meta.type.parameters.ts entity.name.type.ts')),
  ...many('TS.PRIMITIVE.TYPES', ts('meta.type.annotation.ts support.type.primitive.ts')),
  ...many(
    'TS.GLOBAL_FUNCTION TS.LOCAL_FUNCTION TS.EXPORTED_FUNCTION TS.INSTANCE_MEMBER_FUNCTION TS.STATIC_MEMBER_FUNCTION',
    TS_FN
  ),
  ...many(
    'TS.PARAMETER',
    ts('meta.method.declaration.ts meta.parameters.ts variable.parameter.ts')
  ),
  ...many('TS.LOCAL_VARIABLE', ts('meta.block.ts meta.var.expr.ts variable.other.readwrite.ts')),
  ...many('TS.GLOBAL_VARIABLE TS.EXPORTED_VARIABLE', TS_VAR),
  ...many('TS.INSTANCE_MEMBER_VARIABLE TS.STATIC_MEMBER_VARIABLE', TS_PROP),
  ...many('TS.DECORATOR', ts('meta.decorator.ts punctuation.decorator.ts')),
  ...many('TS.REGEXP', ts('meta.block.ts string.regexp.ts')),
  ...many('TS.VALID_STRING_ESCAPE', ts('string.template.ts constant.character.escape.ts')),
  ...many('TS.OPERATION_SIGN', ts('keyword.operator.assignment.ts')),
  ...many('GO_KEYWORD', go('keyword.control.go')),
  ...many('GO_STRING', go('string.quoted.double.go')),
  ...many('GO_NUMBER', go('constant.numeric.decimal.go')),
  ...many('GO_LINE_COMMENT', go('comment.line.double-slash.go')),
  ...many('GO_BLOCK_COMMENT', go('comment.block.go')),
  ...many('GO_PACKAGE', go('entity.name.type.package.go')),
  ...many('GO_TYPE_SPECIFICATION GO_TYPE_REFERENCE', go('entity.name.type.go')),
  ...many('GO_BUILTIN_TYPE_REFERENCE', go('storage.type.string.go')),
  ...many('GO_LOCAL_FUNCTION GO_EXPORTED_FUNCTION', go('entity.name.function.go')),
  ...many('GO_LOCAL_FUNCTION_CALL GO_EXPORTED_FUNCTION_CALL GO_BUILTIN_FUNCTION_CALL', GO_CALL),
  ...many('GO_FUNCTION_PARAMETER GO_METHOD_RECEIVER', go('variable.parameter.go')),
  ...many('GO_LOCAL_VARIABLE GO_PACKAGE_LOCAL_VARIABLE GO_PACKAGE_EXPORTED_VARIABLE', GO_VAR),
  ...many('GO_STRUCT_LOCAL_MEMBER GO_STRUCT_EXPORTED_MEMBER', go('variable.other.property.go')),
  ...many('GO_LOCAL_CONSTANT GO_PACKAGE_LOCAL_CONSTANT GO_PACKAGE_EXPORTED_CONSTANT', GO_CONST),
  ...many('GO_BUILTIN_CONSTANT', go('constant.language.boolean.go')),
  ...many('GO_VALID_STRING_ESCAPE', go('string.quoted.double.go constant.character.escape.go')),
  ...many('GO_OPERATOR', go('keyword.operator.assignment.go')),
  ...many('org.rust.KEYWORD', rust('keyword.other.rust')),
  ...many('org.rust.EOL_COMMENT', rust('comment.line.double-slash.rust')),
  ...many('org.rust.BLOCK_COMMENT', rust('comment.block.rust')),
  ...many('org.rust.FUNCTION org.rust.METHOD org.rust.ASSOC_FUNCTION', RS_FN),
  ...many('org.rust.FUNCTION_CALL org.rust.METHOD_CALL org.rust.ASSOC_FUNCTION_CALL', RS_CALL),
  ...many('org.rust.MACRO', rust('meta.macro.rust entity.name.function.macro.rust')),
  ...many('org.rust.STRUCT', rust('entity.name.type.struct.rust')),
  ...many('org.rust.ENUM org.rust.ENUM_VARIANT org.rust.TRAIT org.rust.TYPE_ALIAS', RS_TYPE),
  ...many('org.rust.TYPE_PARAMETER org.rust.LIFETIME', rust('entity.name.type.lifetime.rust')),
  ...many(
    'org.rust.PARAMETER org.rust.MUT_PARAMETER',
    rust('meta.function.definition.rust variable.other.rust')
  ),
  ...many('org.rust.SELF_PARAMETER org.rust.SELF_EXPRESSION', rust('variable.language.self.rust')),
  ...many('org.rust.CRATE', rust('meta.use.rust entity.name.namespace.rust')),
];
