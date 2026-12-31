// Expo substitutes EXPO_PUBLIC values at bundle time. Never replay requests on a second origin.
export function resolveTarget(mode: string, url: string, development: boolean) {
  if (mode !== 'live' && mode !== 'mock') throw Error('Unknown ORBIT API mode');
  const mock = mode === 'mock';
  if (mock && !development) throw Error('Mock mode requires a development build');
  const origin = url.trim().replace(/\/$/, '');
  if (!/^https?:\/\/[\w.-]+(:\d+)?$/.test(origin))
    throw Error('Configure an ORBIT API origin without a path');
  if (!mock && !origin.startsWith('https://')) throw Error('Live API requires HTTPS');
  if (
    mock &&
    !/^http:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+):4100$/.test(
      origin,
    )
  )
    throw Error('Mock API requires a private development host on port 4100');
  return { mock, origin };
}
const mode = process.env.EXPO_PUBLIC_ORBIT_MODE || 'live';
export const target = resolveTarget(
  mode,
  mode === 'mock'
    ? process.env.EXPO_PUBLIC_MOCK_URL || 'http://127.0.0.1:4100'
    : process.env.EXPO_PUBLIC_API_URL || '',
  __DEV__,
);
export function checkMode(response: Response) {
  const sandbox = response.headers.get('x-orbit-mode') === 'mock';
  if (sandbox !== target.mock) throw Error('Wrong ORBIT server. Check API configuration.');
}
