import {randomBytes} from 'node:crypto';
import {writeFileSync} from 'node:fs';

try {
  writeFileSync(new URL('./.env',import.meta.url),'PAD_GAME_TOKEN='+randomBytes(32).toString('hex')+'\n',{flag:'wx',mode:0o600});
  console.log('Created .env beside the pad. Use its PAD_GAME_TOKEN in the hosting service and Windows connector.');
} catch (error) {
  if (error.code!=='EEXIST') throw error;
  console.log('Existing .env preserved.');
}
