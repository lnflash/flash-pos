import {getStateFromPath} from '@react-navigation/native';
import queryString from 'query-string';

// React Navigation and js-lnurl decode query strings with decode-uri-component
// (through query-string). Versions up to 0.5.0 took time quadratic in the
// number of invalid percent sequences, so a crafted link or NFC payload of a
// few kilobytes froze the JS thread for many seconds. package.json pins the
// fixed 0.5.1, and patches/ keeps that ESM-only release loadable through
// require(), which is how query-string loads it.
describe('query string decoding', () => {
  const paramsOf = (path: string) => getStateFromPath(path)?.routes[0].params;

  it('decodes ordinary query values', () => {
    expect(
      paramsOf('/pay?accent=%C3%A9&note=a%20b&emoji=%F0%9F%98%80'),
    ).toEqual({
      accent: 'é',
      note: 'a b',
      emoji: '😀',
    });
  });

  it('leaves malformed escapes as they are', () => {
    expect(paramsOf('/pay?a=%E0%A4%A&b=100%')).toEqual({
      a: '%E0%A4%A',
      b: '100%',
    });
  });

  it('decodes through the query-string copy js-lnurl uses', () => {
    expect(queryString.parse('tag=withdrawRequest&k1=ab%20cd')).toEqual({
      tag: 'withdrawRequest',
      k1: 'ab cd',
    });
  });

  it('parses a hostile query without hanging', () => {
    // Structurally valid percent-escapes that are not valid UTF-8, the worst case.
    const hostile = '%ea%ba%5a'.repeat(300);

    const start = Date.now();
    const state = getStateFromPath(`/pay?amount=${hostile}`);
    queryString.parse(`amount=${hostile}`);
    const elapsed = Date.now() - start;

    expect(state?.routes[0].name).toBe('pay');
    // The vulnerable version needs over ten seconds for this input; the fixed one a few ms.
    expect(elapsed).toBeLessThan(1000);
  });
});
