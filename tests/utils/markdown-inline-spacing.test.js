import { describe, expect, it } from 'vitest';
import { htmlToMarkdown, markdownToHtml } from '../../scripts/utils/html.js';

describe('rich Markdown inline whitespace', () => {
  it.each([
    ['Before <em>the next phrase </em>continues.', 'Before *the next phrase* continues.'],
    ['Before <i> this phrase</i> continues.', 'Before  *this phrase* continues.'],
    ['Before <strong>the next phrase </strong>continues.', 'Before **the next phrase** continues.'],
    ['Before <b> this phrase </b>continues.', 'Before  **this phrase** continues.'],
    ['One<em> </em>two', 'One two'],
    ['One<strong>\t </strong>two', 'One\t two'],
    ['前<em>猫。 </em>次', '前*猫。* 次'],
    ['A<em>🚀</em>B', 'A<em>🚀</em>B'],
    ['pre<em>fix</em>ed', 'pre*fix*ed'],
    ['<strong>word</strong>next', '**word**next'],
    ['A<em>?</em>B', 'A<em>?</em>B'],
    ['Text<strong>value.</strong>next', 'Text<strong>value.</strong>next'],
    ['a<em>b</em><em>c</em>d', 'a<em>b</em><em>c</em>d'],
    ['a<strong>b</strong><strong>c</strong>d', 'a<strong>b</strong><strong>c</strong>d'],
    ['<em>A </em><a href="https://example.org/read?a=1&amp;b=2">linked <strong>word </strong></a>continues', '*A* [linked **word** ](https://example.org/read?a=1&b=2)continues'],
    ['<ul><li>Prefix<em>?</em>suffix <b> words </b>end</li></ul>', '- Prefix<em>?</em>suffix  **words** end']
  ])('preserves source text boundaries in %s', (input, expected) => {
    expect(htmlToMarkdown(input)).toBe(expected);
  });

  it('restricts inline HTML fallback to sanitized formatting tags', () => {
    const result = htmlToMarkdown('A<em onclick="run()">?</em>B<script>run()</script>');
    expect(result).toBe('A<em>?</em>B');
    expect(result).not.toContain('onclick');
    expect(result).not.toContain('script');
  });
});

describe('inline Markdown code', () => {
  it.each([
    ['&#96;name&#96;', '`` `name` ``', '`name`'],
    ['&#96;&#96;&#96;', '```` ``` ````', '```'],
    ['before&#96;&#96;after', '```before``after```', 'before``after'],
    ['  preserved spaces  ', '`   preserved spaces   `', '  preserved spaces  '],
    ['first\nsecond', '`first second`', 'first second'],
    ['<strong>literal</strong>', '`literal`', 'literal']
  ])('preserves code content %s', (input, output, code) => {
    expect(htmlToMarkdown('Use <code>' + input + '</code> here.')).toBe('Use ' + output + ' here.');
    expect(markdownToHtml('Use ' + output + ' here.')).toBe('Use <code>' + code + '</code> here.');
  });

  it('keeps neighboring code spans separate without inserting visible characters', () => {
    expect(htmlToMarkdown('Version <span><code>major</code></span><code>minor</code> established.'))
      .toBe('Version <code>major</code><code>minor</code> established.');
  });

  it('does not close an inline code span with part of a longer backtick run', () => {
    expect(markdownToHtml('Use `literal `` middle` here.')).toBe('Use <code>literal `` middle</code> here.');
  });
});
