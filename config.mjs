export function readPort(name, fallback) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(value) || value < 1 || value > 65535) throw new Error('Invalid ' + name);
  return value;
}

export function siteOrigin(value) {
  const url = new URL(value);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) throw new Error('Use the root HTTP(S) address of the pad.');
  return url.origin;
}

export function gameToken() {
  const token = process.env.PAD_GAME_TOKEN || '';
  if (token && !/^[A-Za-z0-9_-]{32,128}$/.test(token)) throw new Error('Set PAD_GAME_TOKEN. Run node setup.mjs to generate a game secret.');
  return token;
}