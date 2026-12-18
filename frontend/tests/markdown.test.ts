import { assert, test } from 'vitest'
import { markdown, noteDirection as direction } from '../src/spa/knowledge/markdown'

test('mixed Markdown preserves text direction and escapes scripts', () => {
  const render = (text: string) => markdown(text, key => key)
  assert.equal(direction('# TechUp\nسلام، مهم‌ترین خبرهای هوش مصنوعی را مرور می‌کنیم.'), 'rtl');
  assert.equal(direction('سلام\n[منبع](https://example.com/a-very-long-english-url)\n```js\nconst englishCode = true;\n```'), 'rtl');
  assert.equal(direction('## English note\nA normal English paragraph.'), 'ltr');
  assert.equal(direction('שלום עולם'), 'rtl');
  assert.equal(direction('۱۲۳ — **'), 'ltr');
  const html = render('# عنوان\nسلام با `GPT-6`\n\nEnglish paragraph.\n- فهرست\n- [ ] بررسی\n> نقل قول\n\n| نام | Value |\n| --- | ---: |\n| فارسی | 42 |\n\n```js\nconst value = 42;\n```');
  assert.match(html, /<p dir="ltr">English paragraph\.<\/p>/);
  assert.match(render('OpenAI مدل جدید هوش مصنوعی را معرفی کرد.'), /<p dir="rtl">/);
  assert.match(html, /<li class="md-task" dir="rtl">/);
  assert.match(html, /<blockquote dir="rtl">/);
  assert.match(html, /<th dir="rtl" style="text-align:start">نام/);
  assert.match(html, /<th dir="ltr" style="text-align:right">Value/);
  assert.match(html, /<pre><code>const value = 42;<\/code><\/pre>/);
  assert.ok(!render('<script>alert(1)</script>').includes('<script>'));
})
