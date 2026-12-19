import { describe, expect, it } from 'vitest';
import { detectLanguage } from './lang';

describe('detectLanguage', () => {
  it('knows the six languages', () => {
    expect(detectLanguage('The council said that the plan was not ready, but they are sure that it will be with the next vote for the city.')).toBe('en');
    expect(detectLanguage('De gemeente heeft een plan voor het nieuwe park, maar het is niet zeker dat de bewoners er mee instemmen en ook niet wanneer.')).toBe('nl');
    expect(detectLanguage('Der Stadtrat hat den Plan mit einer klaren Mehrheit beschlossen, und auch die Bürger sind mit dem Ergebnis nicht unzufrieden.')).toBe('de');
    expect(detectLanguage('Le conseil a présenté une carte pour les habitants qui est dans la ville, mais ce plan ne sera pas prêt avec les travaux.')).toBe('fr');
    expect(detectLanguage('El consejo presentó una propuesta para los vecinos que viven en la ciudad, pero el plan no está listo y se votará más tarde.')).toBe('es');
    expect(detectLanguage('Il consiglio ha presentato una proposta per gli abitanti che vivono nella città, ma il piano non è pronto e sono più i dubbi.')).toBe('it');
  });

  it('says nothing about short or foreign text', () => {
    expect(detectLanguage('')).toBeNull();
    expect(detectLanguage('Hello world')).toBeNull();
    expect(detectLanguage('東京は日本の首都であり、世界でも有数の大都市として知られています。')).toBeNull();
  });
});
