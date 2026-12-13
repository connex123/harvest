import fs from 'node:fs';
import path from 'node:path';

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadEnvFile(path.join(process.cwd(), '.env.local'));
loadEnvFile(path.join(process.cwd(), '.env'));

const apiKey = (process.env.COINGECKO_PRO_API_KEY || process.env.COINGECKO_API_KEY || '').trim();
if (!apiKey || apiKey === 'your_coingecko_analyst_api_key_here') {
  console.error('FAIL: COINGECKO_PRO_API_KEY is not set in .env.local or environment.');
  process.exit(1);
}

const baseUrl = 'https://pro-api.coingecko.com/api/v3';

async function checkEndpoint(label, endpointPath) {
  const start = Date.now();
  const res = await fetch(`${baseUrl}${endpointPath}`, {
    headers: {
      accept: 'application/json',
      'x-cg-pro-api-key': apiKey,
    },
  });
  const ms = Date.now() - start;
  if (!res.ok) {
    const snippet = await res.text().catch(() => '');
    throw new Error(`${label} -> HTTP ${res.status}: ${snippet.slice(0, 160)}`);
  }
  const json = await res.json();
  console.log(`PASS [${ms}ms] ${label}`);
  return json;
}

async function main() {
  await checkEndpoint(
    'FX simple/price',
    '/simple/price?ids=usd-coin,solana&vs_currencies=usd,eur,gbp,cad,aud,ngn'
  );
  await checkEndpoint(
    'Solana simple token_price (SOL, JUP, WIF)',
    '/onchain/simple/networks/solana/token_price/So11111111111111111111111111111111111111112,JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN,EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm'
  );
  await checkEndpoint(
    'Solana token OHLCV hour (SOL)',
    '/onchain/networks/solana/tokens/So11111111111111111111111111111111111111112/ohlcv/hour?limit=10'
  );
  await checkEndpoint(
    'Solana token info & GT score (WIF)',
    '/onchain/networks/solana/tokens/EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm/info'
  );
  await checkEndpoint(
    'Solana wallet balances (public mainnet wallet)',
    '/onchain/wallets/86xCnPeV69n6t3DnyGvkKobf9FdN2H9oiVDdaMpo2MMY/balances?networks=solana'
  );

  const jupKey = (process.env.JUPITER_API_KEY || '').trim();
  if (jupKey && jupKey !== 'optional_jupiter_api_key') {
    const start = Date.now();
    const jRes = await fetch(
      'https://api.jup.ag/swap/v2/order?inputMint=So11111111111111111111111111111111111111112&outputMint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v&amount=100000000',
      { headers: { accept: 'application/json', 'x-api-key': jupKey } }
    );
    const ms = Date.now() - start;
    if (!jRes.ok) {
      throw new Error(`Jupiter Swap v2 /order -> HTTP ${jRes.status}`);
    }
    console.log(`PASS [${ms}ms] Jupiter Swap v2 /order`);
  } else {
    console.log('SKIP Jupiter Swap v2 /order (JUPITER_API_KEY not set)');
  }

  console.log('\nAll live CoinGecko Analyst endpoints verified cleanly.');
}

main().catch((err) => {
  console.error('FAIL:', err.message);
  process.exit(1);
});
