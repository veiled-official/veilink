export function loadEnv() {
  try {
    process.loadEnvFile(new URL('../.env', import.meta.url));
  } catch {}
  const env = {
    token: process.env.VEILED_BOT_TOKEN?.replace(/^Bot\s+/i, '').trim(),
    apiBase: (process.env.VEILED_API_URL || 'https://veiled.lol/api/v1').replace(/\/+$/, ''),
    veilinkUrl: (process.env.VEILINK_URL || 'http://127.0.0.1:2333').replace(/\/+$/, ''),
    veilinkPassword: process.env.VEILINK_PASSWORD,
  };
  const missing = [['VEILED_BOT_TOKEN', env.token], ['VEILINK_PASSWORD', env.veilinkPassword]].filter(([, value]) => !value).map(([name]) => name);
  if (missing.length) throw new Error(`Set ${missing.join(' and ')} in example/bot/.env.`);
  return env;
}
