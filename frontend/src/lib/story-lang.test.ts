import { describe, expect, it } from 'vitest';
import { storyLang, wantsTranslation } from './story-lang';

describe('storyLang', () => {
  it('takes Compass reading first', () => {
    expect(storyLang({ ai: { lang: 'de', dek: '', points: [], topics: [], model: '' }, title: 'The', content: '' })).toBe('de');
  });
  it('guesses from the text', () => {
    const content = '<p>Der Minister sagte, dass die Regierung nicht mit dem Plan einverstanden ist und auch noch nach einer Lösung sucht, die für alle gut ist und die wird.</p>';
    expect(storyLang({ title: 'Die Regierung', content })).toBe('de');
  });
  it('wants a translation only for a language the person does not read', () => {
    expect(wantsTranslation('de', ['en', 'nl'])).toBe(true);
    expect(wantsTranslation('nl', ['en', 'nl'])).toBe(false);
    expect(wantsTranslation(null, ['en'])).toBe(false);
  });
});
