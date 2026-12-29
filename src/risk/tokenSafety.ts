import { type Address, type PublicClient } from 'viem';
import { erc20Abi } from '../chain/abis.js';
import { getTokenMeta } from '../chain/tokens.js';
import { quoteBestRoute } from '../copy/router.js';
import { WETH } from '../config/constants.js';

export interface TokenSafetyResult {
  ok: boolean;
  reason: string;
}

export async function assessToken(params: {
  client: PublicClient;
  token: Address;
  requireSellSimulation: boolean;
}): Promise<TokenSafetyResult> {
  const { client, token, requireSellSimulation } = params;

  const bytecode = await client.getBytecode({ address: token });
  if (!bytecode || bytecode === '0x') {
    return { ok: false, reason: 'token has no contract bytecode' };
  }

  try {
    const meta = await getTokenMeta(client, token);
    if (meta.decimals < 0 || meta.decimals > 18) {
      return { ok: false, reason: `unsupported token decimals: ${meta.decimals}` };
    }
    if (!meta.symbol || meta.symbol.length > 24) {
      return { ok: false, reason: 'token symbol looks invalid' };
    }
  } catch {
    return { ok: false, reason: 'token metadata could not be read' };
  }

  try {
    await client.readContract({
      address: token,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [token],
    });
  } catch {
    return { ok: false, reason: 'token does not behave like ERC-20' };
  }

  if (requireSellSimulation) {
    const probe = 10n ** 15n;
    const buyQuote = await quoteBestRoute({
      client,
      tokenIn: WETH,
      tokenOut: token,
      amountIn: probe,
    });
    if (!buyQuote || buyQuote.amountOut <= 0n) {
      return { ok: false, reason: 'no usable WETH liquidity for this token' };
    }

    const sellQuote = await quoteBestRoute({
      client,
      tokenIn: token,
      tokenOut: WETH,
      amountIn: buyQuote.amountOut / 2n > 0n ? buyQuote.amountOut / 2n : buyQuote.amountOut,
    });
    if (!sellQuote || sellQuote.amountOut <= 0n) {
      return { ok: false, reason: 'sell quote failed; token may be illiquid or honeypot-like' };
    }
  }

  return { ok: true, reason: 'ok' };
}
