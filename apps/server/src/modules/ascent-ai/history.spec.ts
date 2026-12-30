import { estimateSamples, validBar } from './history.service';

describe('Research history', () => {
  test('reproduces the 15-minute sample count and accounts for the selected horizon', () => {
    expect(estimateSamples(930,12)).toBe(173);
    expect(estimateSamples(2017,12)).toBe(390);
    expect(estimateSamples(2017,25)).toBe(383);
    expect(estimateSamples(10,12)).toBe(0);
  });

  test('excludes open, non-finite, and malformed candles', () => {
    const bar = {timestamp:100,open:1,high:3,low:1,close:2,volume:0};
    expect(validBar(bar,100)).toBe(true);
    expect(validBar(bar,99)).toBe(false);
    expect(validBar({...bar,low:2},100)).toBe(false);
    expect(validBar({...bar,volume:NaN},100)).toBe(false);
  });
});
