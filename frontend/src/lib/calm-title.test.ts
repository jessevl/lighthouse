import { describe, expect, it } from 'vitest';
import { calmTitle, capitalShare, wasCalmed } from './calm-title';

describe('calmTitle: punctuation', () => {
  it('collapses runs of ! and ?', () => {
    expect(calmTitle('Wait what??')).toBe('Wait what?');
    expect(calmTitle('Really?!')).toBe('Really?');
    expect(calmTitle('Really?!?!')).toBe('Really?');
    expect(calmTitle('Look at this!!! now')).toBe('Look at this! now');
  });
  it('strips a trailing !', () => {
    expect(calmTitle('A good day!')).toBe('A good day');
    expect(calmTitle('A good day !!')).toBe('A good day');
  });
  it('collapses ellipses to one', () => {
    expect(calmTitle('Hmm……')).toBe('Hmm…');
    expect(calmTitle('Hmm... and then')).toBe('Hmm… and then');
    expect(calmTitle('Hmm.... ')).toBe('Hmm…');
  });
  it('leaves single marks and ordinary dots alone', () => {
    expect(calmTitle('Is it done? Yes. Version 2.0')).toBe('Is it done? Yes. Version 2.0');
  });
});

describe('calmTitle: emoji', () => {
  it('strips emoji, flags and joiners and tidies the spaces', () => {
    expect(calmTitle('🔥 Best chisels 🔥')).toBe('Best chisels');
    expect(calmTitle('Road trip 🇳🇱 day 3')).toBe('Road trip day 3');
    expect(calmTitle('We 👨‍👩‍👧 cook')).toBe('We cook');
    expect(calmTitle('Thumbs 👍🏽 up')).toBe('Thumbs up');
  });
  it('keeps digits and symbols that are not emoji', () => {
    expect(calmTitle('Top 10 #1 tips & tricks')).toBe('Top 10 #1 tips & tricks');
  });
  it('gives the original back when only emoji were there', () => {
    expect(calmTitle('🔥🔥')).toBe('🔥🔥');
  });
});

describe('calmTitle: mostly capitals become a sentence', () => {
  it('sentence-cases a shouted title', () => {
    expect(calmTitle('THIS IS THE BEST WORKBENCH EVER')).toBe('This is the best workbench ever');
  });
  it('keeps allow-listed acronyms', () => {
    expect(calmTitle('NASA AND THE USA GO TO THE MOON')).toBe('NASA and the USA go to the moon');
    expect(calmTitle('BUILDING A DIY PC WITH A GPU')).toBe('Building a DIY PC with a GPU');
  });
  it('lowers short caps words that are not on the list', () => {
    expect(calmTitle('WHY IS THE SKY BLUE')).toBe('Why is the sky blue');
  });
  it('keeps a lone I and contractions', () => {
    expect(calmTitle("I TRIED IT AND I'M DONE")).toBe("I tried it and I'm done");
  });
  it('capitalises after a sentence end', () => {
    expect(calmTitle('IT BROKE. NOW WHAT? WE FIX IT')).toBe('It broke. Now what? We fix it');
  });
  it('applies the punctuation rules first', () => {
    expect(calmTitle("YOU WON'T BELIEVE THIS!!!")).toBe("You won't believe this");
  });
  it('works with accents', () => {
    expect(calmTitle('ÉCOLE DES BEAUX-ARTS')).toBe('École des beaux-arts');
  });
});

describe('calmTitle: acronyms are kept, never made', () => {
  it('does not shout a lower-case word on the list', () => {
    expect(calmTitle('A LED LIGHT FOR MY DESK')).toBe('A LED light for my desk');
    expect(calmTitle('a led light and the tv')).toBe('a led light and the tv');
    expect(calmTitle('WHY AI MATTERS')).toBe('Why AI matters');
    expect(calmTitle('Why ai matters')).toBe('Why ai matters');
  });
});

describe('calmTitle: mixed case lowers only long shouting', () => {
  it('lowers an ALL CAPS word of more than four letters', () => {
    expect(calmTitle('I built a TERRIBLE shelf')).toBe('I built a terrible shelf');
  });
  it('keeps caps words of four letters or fewer', () => {
    expect(calmTitle('Why THIS works on every CNC and LED')).toBe('Why THIS works on every CNC and LED');
  });
  it('keeps an ordinary title untouched', () => {
    expect(calmTitle('How a heat shield is tested')).toBe('How a heat shield is tested');
    expect(calmTitle('Shooting a city at night with one lens')).toBe('Shooting a city at night with one lens');
  });
  it('capitalises a lowered first word', () => {
    expect(calmTitle('AMAZING trick for your garden hose and tools')).toBe('Amazing trick for your garden hose and tools');
  });
  it('does not touch mixed-case brand names', () => {
    expect(calmTitle('iPhone vs YouTube Premium')).toBe('iPhone vs YouTube Premium');
  });
  it('lowers a five-letter word but not a four-letter one next to it', () => {
    expect(calmTitle('Please STOP this HORRIBLE habit now')).toBe('Please STOP this horrible habit now');
  });
  it('combines with the punctuation rules', () => {
    expect(calmTitle('I TRIED Hand-Cut Dovetails… And THIS Happened?!')).toBe('I tried Hand-Cut Dovetails… And THIS Happened?');
  });
});

describe('calmTitle: edges', () => {
  it('handles empty and blank titles', () => {
    expect(calmTitle('')).toBe('');
    expect(calmTitle('   ')).toBe('');
  });
  it('leaves a title with no letters alone', () => {
    expect(calmTitle('2024 / 05')).toBe('2024 / 05');
  });
  it('trims', () => {
    expect(calmTitle('  Quiet title  ')).toBe('Quiet title');
  });
  it('is idempotent', () => {
    for (const t of ['THIS IS WILD!!!', 'I TRIED Hand-Cut Dovetails… And THIS Happened?!', '🔥 NASA AND ME 🔥', 'Plain title']) {
      expect(calmTitle(calmTitle(t))).toBe(calmTitle(t));
    }
  });
});

describe('capitalShare and wasCalmed', () => {
  it('counts only letters', () => {
    expect(capitalShare('ABC def')).toBeCloseTo(0.5);
    expect(capitalShare('1234')).toBe(0);
    expect(capitalShare('AB')).toBe(1);
  });
  it('treats exactly half as not "more than half"', () => {
    expect(calmTitle('AB cd')).toBe('AB cd');
  });
  it('says whether anything changed', () => {
    expect(wasCalmed('Plain title')).toBe(false);
    expect(wasCalmed('Plain title!')).toBe(true);
  });
});
