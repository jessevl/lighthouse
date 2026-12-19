import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Entry } from '@/types/api';
import { api } from '@/api/client';
import { isPassageOfStory, nearestSpeedIndex, setTTSHooks, SPEEDS, useTTSStore } from './tts';

const story = (id: string) => ({ id, title: `Story ${id}`, content: '', feed_id: '1' }) as unknown as Entry;
const withText = (id: string) => ({ ...story(id), content: '<p>Picked from the list. It has words.</p>' }) as Entry;
const chunk = (index: number) => ({ index, text: 'x', audioBlob: new Blob(), audioUrl: `blob:${index}` });

beforeEach(() => {
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} }));
  setTTSHooks({});
  useTTSStore.setState({
    currentEntry: story('1'),
    fetchingTextFor: null,
    chunks: [chunk(0)],
    pendingPassages: ['Only passage.'],
    nextPassageIndex: 1,
    isRenderingPassage: false,
    currentChunkIndex: 0,
    generationStatus: 'done',
    isPlaying: true,
    positionSeconds: 3,
    stalled: false,
    speed: 1,
    durations: {},
  });
});

describe('the end of a story', () => {
  it('tells the player, which picks what plays next', () => {
    const done = vi.fn();
    setTTSHooks({ done });
    useTTSStore.getState().chunkEnded();
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('without a player the story stops and is forgotten', () => {
    useTTSStore.getState().chunkEnded();
    expect(useTTSStore.getState().currentEntry).toBeNull();
    expect(useTTSStore.getState().isPlaying).toBe(false);
  });

  it('moves on to the next passage inside a story, and waits when it is not rendered yet', () => {
    useTTSStore.setState({ pendingPassages: ['One.', 'Two.', 'Three.'], chunks: [chunk(0), chunk(1)], generationStatus: 'generating', nextPassageIndex: 2, isRenderingPassage: true });
    useTTSStore.getState().chunkEnded();
    expect(useTTSStore.getState().currentChunkIndex).toBe(1);
    useTTSStore.getState().chunkEnded();
    expect(useTTSStore.getState().stalled).toBe(true);
    useTTSStore.getState().receivePassage(2, 'Three.', new Blob());
    expect(useTTSStore.getState().currentChunkIndex).toBe(2);
    expect(useTTSStore.getState().stalled).toBe(false);
  });
});

describe('starting a story', () => {
  it('a story started while another plays replaces it, with the server\'s passages of the story', async () => {
    const asked = vi.spyOn(api, 'getSpeechPassages').mockResolvedValue({ passages: ['Picked from the list.'], voice: 'af_heart', lang: 'en' });
    // The audio is asked for and never comes: the test drives the passages itself.
    const audio = vi.spyOn(api, 'getSpeechAudio').mockReturnValue(new Promise(() => {}));
    useTTSStore.getState().playEntry(withText('9'));
    expect(useTTSStore.getState().fetchingTextFor).toBe('9');
    await vi.waitFor(() => expect(useTTSStore.getState().currentEntry?.id).toBe('9'));
    const s = useTTSStore.getState();
    expect(asked).toHaveBeenCalledWith('9');
    expect(s.generationStatus).toBe('generating');
    expect(s.pendingPassages.join(' ')).toContain('Picked from the list.');
    asked.mockRestore();
    audio.mockRestore();
  });

  it('the current story toggles instead of starting over', () => {
    useTTSStore.getState().playEntry(story('1'));
    expect(useTTSStore.getState().isPlaying).toBe(false);
    expect(useTTSStore.getState().chunks).toHaveLength(1);
  });

  it('paused, its first passage waits for play; otherwise it plays at once', async () => {
    const asked = vi.spyOn(api, 'getSpeechPassages').mockResolvedValue({ passages: ['Picked from the list.'], voice: 'af_heart', lang: 'en' });
    // The audio is asked for and never comes: the test drives the passages itself.
    const audio = vi.spyOn(api, 'getSpeechAudio').mockReturnValue(new Promise(() => {}));
    useTTSStore.getState().playEntry(withText('9'), { paused: true });
    await vi.waitFor(() => expect(useTTSStore.getState().currentEntry?.id).toBe('9'));
    useTTSStore.getState().receivePassage(0, useTTSStore.getState().pendingPassages[0], new Blob());
    expect(useTTSStore.getState().isPlaying).toBe(false);

    useTTSStore.getState().playEntry(withText('10'));
    await vi.waitFor(() => expect(useTTSStore.getState().currentEntry?.id).toBe('10'));
    useTTSStore.getState().receivePassage(0, useTTSStore.getState().pendingPassages[0], new Blob());
    expect(useTTSStore.getState().isPlaying).toBe(true);
    asked.mockRestore();
    audio.mockRestore();
  });

  it('a passage still on its way from the story before is not taken into the new one', () => {
    const s = { generationStatus: 'generating' as const, pendingPassages: ['New one.', 'New two.'] };
    expect(isPassageOfStory(s, 1, 'New two.')).toBe(true);
    expect(isPassageOfStory(s, 1, 'Old story, paragraph two.')).toBe(false);
    expect(isPassageOfStory(s, 5, 'Old story, paragraph six.')).toBe(false);
    expect(isPassageOfStory({ ...s, generationStatus: 'idle' }, 0, 'New one.')).toBe(false);
  });
});

describe('speed', () => {
  it('is applied once: the server speaks at 1x in the story\'s voice and the audio element plays at the speed', async () => {
    const audio = vi.spyOn(api, 'getSpeechAudio').mockResolvedValue(new Blob(['x'], { type: 'audio/mpeg' }));
    useTTSStore.setState({
      speed: 1.5,
      voice: 'af_heart',
      generationStatus: 'generating',
      pendingPassages: ['Hello there.'],
      nextPassageIndex: 0,
      isRenderingPassage: false,
      chunks: [],
      currentChunkIndex: -1,
    });
    useTTSStore.getState().requestNextPassage();
    await vi.waitFor(() => expect(audio).toHaveBeenCalledWith('1', 0, 'af_heart'));
    await vi.waitFor(() => expect(useTTSStore.getState().chunks).toHaveLength(1));
    audio.mockRestore();
  });

  it('seeks in real seconds: one second at 2x is two seconds of speech', () => {
    useTTSStore.setState({ speed: 2, durations: { 0: 10 }, pendingPassages: ['x'.repeat(100)], currentChunkIndex: 0, positionSeconds: 4 });
    useTTSStore.getState().seekBy(1);
    expect(useTTSStore.getState().positionSeconds).toBeCloseTo(6, 5);
  });
});

describe('seeking', () => {
  it('lands in the right passage and clamps to what is rendered', () => {
    useTTSStore.setState({ pendingPassages: ['a'.repeat(100), 'b'.repeat(100), 'c'.repeat(100)], chunks: [chunk(0), chunk(1)], durations: { 0: 10, 1: 10 }, currentChunkIndex: 0, positionSeconds: 0, generationStatus: 'done', nextPassageIndex: 3 });
    useTTSStore.getState().seekToMedia(13);
    expect(useTTSStore.getState().currentChunkIndex).toBe(1);
    expect(useTTSStore.getState().positionSeconds).toBeCloseTo(3, 5);
    useTTSStore.getState().seekToMedia(28); // the third passage is not rendered
    expect(useTTSStore.getState().currentChunkIndex).toBe(1);
  });
});

describe('paragraphs and stop', () => {
  it('nextParagraph moves on only when the next passage is rendered', () => {
    useTTSStore.setState({ pendingPassages: ['One.', 'Two.', 'Three.'], chunks: [chunk(0), chunk(1)], generationStatus: 'generating', nextPassageIndex: 2, currentChunkIndex: 0 });
    useTTSStore.getState().nextParagraph();
    expect(useTTSStore.getState().currentChunkIndex).toBe(1);
    useTTSStore.getState().nextParagraph();
    expect(useTTSStore.getState().currentChunkIndex).toBe(1);
  });

  it('nextParagraph does nothing before anything plays', () => {
    useTTSStore.setState({ currentChunkIndex: -1 });
    useTTSStore.getState().nextParagraph();
    expect(useTTSStore.getState().currentChunkIndex).toBe(-1);
  });

  it('stop clears the player', () => {
    useTTSStore.getState().stop();
    expect(useTTSStore.getState().currentEntry).toBeNull();
    expect(useTTSStore.getState().pendingPassages).toEqual([]);
  });
});

describe('speed steps', () => {
  it('start from the nearest step, so 0.5 and a speed between steps never wrap early', () => {
    expect(SPEEDS[0]).toBe(0.5);
    expect(nearestSpeedIndex(0.5)).toBe(0);
    expect(nearestSpeedIndex(1.3)).toBe(SPEEDS.indexOf(1.25));
    useTTSStore.setState({ speed: 0.5 });
    useTTSStore.getState().cycleSpeed();
    expect(useTTSStore.getState().speed).toBe(0.75);
    useTTSStore.setState({ speed: 2 });
    useTTSStore.getState().cycleSpeed();
    expect(useTTSStore.getState().speed).toBe(0.5);
    useTTSStore.setState({ speed: 1 });
  });
});
