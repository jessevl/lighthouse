import { describe, expect, it } from 'vitest';
import { closestOf, isTypingTarget } from './event-target';

describe('closestOf', () => {
  it('finds the nearest match from an element, and from a text node via its parent', () => {
    const div = document.createElement('div');
    div.innerHTML = '<button><span>x</span></button>';
    document.body.appendChild(div);
    const span = div.querySelector('span') as Element;
    expect(closestOf(span, 'button')?.tagName).toBe('BUTTON');
    expect(closestOf(span.firstChild, 'button')?.tagName).toBe('BUTTON');
    expect(closestOf(span, 'table')).toBeNull();
  });
  it('does not throw for a window, a document or nothing', () => {
    expect(closestOf(window, 'button')).toBeNull();
    expect(closestOf(document, 'button')).toBeNull();
    expect(closestOf(null, 'button')).toBeNull();
    expect(closestOf({} as EventTarget, 'button')).toBeNull();
  });
  it('reads an element of another document (an iframe)', () => {
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    const inner = frame.contentDocument?.createElement('input') as Element;
    frame.contentDocument?.body.appendChild(inner);
    expect(closestOf(inner, 'input')).toBe(inner);
    expect(isTypingTarget(inner)).toBe(true);
  });
});

describe('isTypingTarget', () => {
  it('is false for a window and a plain element', () => {
    expect(isTypingTarget(window)).toBe(false);
    expect(isTypingTarget(document.createElement('div'))).toBe(false);
    expect(isTypingTarget(document.createElement('textarea'))).toBe(true);
  });
});
